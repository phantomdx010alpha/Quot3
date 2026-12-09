/** INVENTED sample mails for the FinTray tests (never real bank text; sender is the example domain). Keep this file tiny. */
export const SENDER = 'alerts@bank.example'

export const MAIL = {
  paymentReceived:
    'Rs.5,000.00 has been credited to your Kotak Bank a/c XX1234 on 03-12-2026 13:38:38 via NEFT transaction from ACME TRADERS. Your Unique Transaction Reference Number (UTR) is: UTR0001 SENDER BRANCH IFSC : ABCD0123456',
  debitAlert: 'Rs.1,200.00 has been debited from your Kotak Bank account XX1234 towards FUNDS TRANSFER TO BETA SUPPLIES on 04-12-2026',
  creditAlert: 'Rs.300.00 has been credited to your Kotak Bank account XX1234 on account of FUNDS TRANSFER FROM DELTA STORES on 04-12-2026',
  neftRequest:
    'Rs.2,000.00 has been processed as per your request for NEFT Transaction on 04-12-2026 at 10:15:00 Destination Account Number : 123456789 Beneficiary Name : GAMMA CO UTR Reference Number : NEFT111',
  neftReturn:
    'NEFT transaction of Rs.2,000.00 has been returned by the beneficiary bank. The amount has been successfully credited to your Kotak Account ending XX1234 on 05-12-2026 at 11:00:00 Bank Name : TESTBANK Beneficiary Name : GAMMA CO Return Reason : ACCOUNT CLOSED Original UTR Number : NEFT111 Return UTR Number : RET222',
  chequeCredit:
    'INR 700.00 is credited to your account XX1234 on 01-12-2026 on account of INST CHEQUE 000777 Available Balance: INR 1,700.00. Combined Available Balance: INR 1,700.00.',
  chequeDebit:
    'INR 700.00 is debited to your account XX1234 on 03-12-2026 on account of INST CHEQUE 000777 Available Balance: INR 1,000.00. Combined Available Balance: INR 1,000.00.',
  chequeReturned: 'cheque no 777 for Rs.700.00 deposited in your account XX1234 has been returned due to INSUFFICIENT FUNDS.',
  genericOnly: 'Your account XX1234 was credited with INR 99.50 on 02-12-2026 as a refund.',
  moneyNoAmount: 'A payment was received on your account but the amount is not shown.',
  otp: 'Your one time password OTP is 123456. Do not share it.'
} as const
