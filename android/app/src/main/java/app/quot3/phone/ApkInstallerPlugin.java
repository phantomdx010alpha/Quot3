package app.quot3.phone;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Phase 315 (Milestone 27, API_CONTRACTS.md M27-12). The ONLY own native code of Quot3.
 * Downloads the new app file (APK) into app-private storage, checks it and opens Android's own installer.
 * It NEVER installs silently: the person always taps "Install" in Android's screen.
 * NOT verified on a real phone: GitHub redirect handling, Range resume, the install intent, "Install unknown apps".
 */
@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {
    private static final String APK_DIR = "apk";
    private static final String EXPECTED_PACKAGE = "app.quot3.phone";
    private static final List<String> ALLOWED_HOSTS = Arrays.asList(
        "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com");
    private static final Pattern FILE_NAME = Pattern.compile("^Quot3-\\d+\\.\\d+\\.\\d+\\.apk$");
    private static final Pattern SHA256 = Pattern.compile("^[0-9a-f]{64}$");
    private static final int MAX_REDIRECTS = 5;
    private static final long MAX_SIZE = 400L * 1024L * 1024L;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean cancelRequested = false;
    private volatile boolean busy = false;

    private File apkDir() {
        File d = new File(getContext().getFilesDir(), APK_DIR);
        if (!d.exists()) //noinspection ResultOfMethodCallIgnored
            d.mkdirs();
        return d;
    }

    private static boolean hostAllowed(URL u) {
        return "https".equals(u.getProtocol()) && ALLOWED_HOSTS.contains(u.getHost().toLowerCase(Locale.ROOT));
    }

    private ConnectivityManager cm() {
        return (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    private boolean isOnline() {
        ConnectivityManager c = cm();
        if (c == null) return false;
        Network n = c.getActiveNetwork();
        if (n == null) return false;
        NetworkCapabilities caps = c.getNetworkCapabilities(n);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private boolean isMetered() {
        ConnectivityManager c = cm();
        return c == null || c.isActiveNetworkMetered();
    }

    private static String sha256Of(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format(Locale.ROOT, "%02x", b));
        return sb.toString();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("online", isOnline());
        r.put("metered", isMetered());
        r.put("freeBytes", getContext().getFilesDir().getUsableSpace());
        r.put("canInstall", getContext().getPackageManager().canRequestPackageInstalls());
        JSArray files = new JSArray();
        File[] list = apkDir().listFiles();
        if (list != null) {
            for (File f : list) {
                JSObject o = new JSObject();
                o.put("name", f.getName());
                o.put("size", f.length());
                o.put("partial", f.getName().endsWith(".part"));
                files.put(o);
            }
        }
        r.put("files", files);
        call.resolve(r);
    }

    @PluginMethod
    public void download(final PluginCall call) {
        final String url = call.getString("url");
        final String fileName = call.getString("fileName");
        final String sha = call.getString("sha256");
        final Long sizeObj = call.getLong("size");
        final boolean onlyUnmetered = Boolean.TRUE.equals(call.getBoolean("onlyUnmetered", true));
        final boolean resume = Boolean.TRUE.equals(call.getBoolean("resume", true));
        if (url == null || fileName == null || sha == null || sizeObj == null
            || !FILE_NAME.matcher(fileName).matches() || !SHA256.matcher(sha).matches()
            || sizeObj <= 0 || sizeObj > MAX_SIZE) {
            call.reject("bad arguments", "BAD_ARGS");
            return;
        }
        final long size = sizeObj;
        final URL first;
        try {
            first = new URL(url);
        } catch (Exception e) {
            call.reject("bad url", "BAD_ARGS");
            return;
        }
        if (!hostAllowed(first)) {
            call.reject("address not allowed", "BAD_ARGS");
            return;
        }
        if (!isOnline()) {
            call.reject("no network", "NO_NETWORK");
            return;
        }
        if (onlyUnmetered && isMetered()) {
            call.reject("metered network", "METERED");
            return;
        }
        if (busy) {
            call.reject("a download is already running", "IO");
            return;
        }
        busy = true;
        cancelRequested = false;
        worker.execute(() -> {
            File part = new File(apkDir(), fileName + ".part");
            File done = new File(apkDir(), fileName);
            HttpURLConnection conn = null;
            try {
                if (done.exists() && done.length() == size) {
                    call.resolve(new JSObject().put("bytes", done.length()));
                    return;
                }
                if (!resume && part.exists()) //noinspection ResultOfMethodCallIgnored
                    part.delete();
                long have = part.exists() ? part.length() : 0L;
                if (have >= size) {
                    //noinspection ResultOfMethodCallIgnored
                    part.delete();
                    have = 0L;
                }
                URL cur = first;
                int hops = 0;
                int code;
                while (true) {
                    conn = (HttpURLConnection) cur.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("Accept-Encoding", "identity");
                    if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
                    code = conn.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || ++hops > MAX_REDIRECTS) {
                            call.reject("too many redirects", "HTTP_" + code);
                            return;
                        }
                        URL next = new URL(cur, loc);
                        if (!hostAllowed(next)) {
                            call.reject("redirect not allowed", "HTTP_" + code);
                            return;
                        }
                        cur = next;
                        continue;
                    }
                    break;
                }
                boolean append;
                if (code == 206) {
                    append = true;
                } else if (code == 200) {
                    append = false;
                    have = 0L; // server ignored Range: restart from zero (not an error)
                } else {
                    call.reject("http " + code, "HTTP_" + code);
                    return;
                }
                if (getContext().getFilesDir().getUsableSpace() < (size - have) + 10L * 1024L * 1024L) {
                    call.reject("not enough space", "STORAGE");
                    return;
                }
                long total = have;
                long lastEmit = 0L;
                try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(part, append)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (cancelRequested) {
                            call.reject("cancelled", "CANCELLED");
                            return;
                        }
                        out.write(buf, 0, n);
                        total += n;
                        if (total > size) break;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 250L) {
                            lastEmit = now;
                            notifyListeners("progress", new JSObject().put("bytes", total).put("total", size));
                        }
                    }
                }
                if (part.length() != size) {
                    //noinspection ResultOfMethodCallIgnored
                    part.delete();
                    call.reject("size mismatch", "SIZE");
                    return;
                }
                if (done.exists()) //noinspection ResultOfMethodCallIgnored
                    done.delete();
                if (!part.renameTo(done)) {
                    call.reject("could not save the file", "IO");
                    return;
                }
                notifyListeners("progress", new JSObject().put("bytes", size).put("total", size));
                call.resolve(new JSObject().put("bytes", size));
            } catch (IOException e) {
                String m = String.valueOf(e.getMessage());
                call.reject("io error", m.contains("ENOSPC") || m.toLowerCase(Locale.ROOT).contains("space") ? "STORAGE" : "IO");
            } catch (Exception e) {
                call.reject("error", "IO");
            } finally {
                if (conn != null) conn.disconnect();
                busy = false;
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelRequested = true;
        call.resolve();
    }

    @PluginMethod
    public void verify(final PluginCall call) {
        final String fileName = call.getString("fileName");
        final String sha = call.getString("sha256");
        final Long sizeObj = call.getLong("size");
        final Long codeObj = call.getLong("versionCode");
        if (fileName == null || sha == null || sizeObj == null || codeObj == null
            || !FILE_NAME.matcher(fileName).matches() || !SHA256.matcher(sha).matches()) {
            call.reject("bad arguments", "BAD_ARGS");
            return;
        }
        worker.execute(() -> {
            JSObject r = new JSObject();
            File f = new File(apkDir(), fileName);
            try {
                if (!f.exists()) {
                    call.resolve(r.put("ok", false).put("why", "missing"));
                    return;
                }
                if (f.length() != sizeObj) {
                    call.resolve(r.put("ok", false).put("why", "size"));
                    return;
                }
                if (!sha.equals(sha256Of(f))) {
                    call.resolve(r.put("ok", false).put("why", "sha"));
                    return;
                }
                PackageInfo info = getContext().getPackageManager().getPackageArchiveInfo(f.getAbsolutePath(), 0);
                if (info == null || !EXPECTED_PACKAGE.equals(info.packageName)) {
                    call.resolve(r.put("ok", false).put("why", "package"));
                    return;
                }
                long code = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
                if (code != codeObj) {
                    call.resolve(r.put("ok", false).put("why", "version"));
                    return;
                }
                call.resolve(r.put("ok", true));
            } catch (Exception e) {
                call.reject("error", "IO");
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        String fileName = call.getString("fileName");
        if (fileName == null || !FILE_NAME.matcher(fileName).matches()) {
            call.reject("bad arguments", "BAD_ARGS");
            return;
        }
        File f = new File(apkDir(), fileName);
        if (!f.exists()) {
            call.reject("file missing", "IO");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("could not open the installer", "IO");
        }
    }

    @PluginMethod
    public void canRequestInstall(PluginCall call) {
        call.resolve(new JSObject().put("allowed", getContext().getPackageManager().canRequestPackageInstalls()));
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("could not open settings", "IO");
        }
    }

    @PluginMethod
    public void deleteFiles(PluginCall call) {
        String keep = call.getString("keep");
        int deleted = 0;
        File[] list = apkDir().listFiles();
        if (list != null) {
            for (File f : list) {
                String n = f.getName();
                if (keep != null && (n.equals(keep) || n.equals(keep + ".part"))) continue;
                if (f.delete()) deleted++;
            }
        }
        call.resolve(new JSObject().put("deleted", deleted));
    }
}
