import { AppShell } from './components/layout/AppShell'
import { ROUTES } from '@shared/routes'
import Dashboard from './pages/Dashboard'
import DesignPreview from './pages/dev/DesignPreview'
import GridDev from './pages/dev/GridDev'
import PerfDev from './pages/dev/PerfDev'
import PrintPreviewDev from './pages/dev/PrintPreviewDev'
import Create from './pages/Create'
import History from './pages/History'
import Customers from './pages/Customers'
import Items from './pages/Items'
import PriceList from './pages/PriceList'
import Games from './pages/Games'
import Settings from './pages/Settings'
import FintrayShell from './pages/fintray/FintrayShell'
import { TitleBar } from './components/layout/TitleBar'
import { useEffect } from 'react'
import { usePath } from './router/routerStore'
import { loadGamesEnabled } from './stores/gamesActions'
import { RouteToastClear } from './components/RouteToastClear'
import { FEATURES } from '@shared/edition'
import { isRouteAvailable } from '@shared/editionGate'

function Page({ path }: { path: string }): React.JSX.Element {
  switch (path) {
    case ROUTES.create:
      return <Create />
    case ROUTES.history:
      return <History />
    case ROUTES.customers:
      return <Customers />
    case ROUTES.items:
      return <Items />
    case ROUTES.pricelist:
      return <PriceList />
    case ROUTES.games:
      return <Games />
    case ROUTES.settings:
      return <Settings />
    case ROUTES.fintray:
    case ROUTES.fintrayHistory:
    case ROUTES.fintrayInsights:
    case ROUTES.fintraySettings:
    case ROUTES.fintrayImport:
      return <FintrayShell path={path} />
    case ROUTES.designPreview:
      return <DesignPreview />
    case ROUTES.devGrid:
      return <GridDev />
    case ROUTES.devPerf:
      return <PerfDev />
    case ROUTES.devPrintPreview:
      return <PrintPreviewDev />
    default:
      return <Dashboard />
  }
}

export default function App(): React.JSX.Element {
  const routed = usePath()
  // Phase 332: a route of a dropped feature (a remembered page, a stale link) shows the Dashboard; nothing of that feature starts.
  const path = isRouteAvailable(routed) ? routed : ROUTES.dashboard
  // Phase 202: read the Games on / off setting once so the side rail, palette and key follow it.
  useEffect(() => { if (FEATURES.games) void loadGamesEnabled() }, [])
  return (
    <div className="q3-app">
      <TitleBar />
      <RouteToastClear />
      <AppShell>
        <Page path={path} />
      </AppShell>
    </div>
  )
}
