import { demoAccounts, demoPin } from '../src/auth/accounts'

/**
 * The sign-in request for one of the demo school's accounts. The sample accounts on the sign-in page open with one
 * click. The school's other people sign in with their mobile number and the demo PIN.
 */
export function demoSignIn(accountId: string): { accountId: string } | { phone: string; pin: string } {
  const account = demoAccounts.find((item) => item.id === accountId)
  return account && !account.featured ? { phone: account.phone, pin: demoPin } : { accountId }
}
