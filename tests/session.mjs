// Signs a browser context in with an account. The server sets the session cookie, which the context shares
// with its pages. The demonstration accounts are listed in src/auth/accounts.ts.
export async function signIn(context, accountId, base = process.env.TEST_BASE_URL || 'http://localhost:3000') {
  const origin = new URL(base).origin
  const response = await context.request.post(origin + '/api/session', { data: { accountId }, headers: { origin } })
  if (!response.ok()) throw new Error('Could not sign in as ' + accountId + ': HTTP ' + response.status())
  const { account } = await response.json()
  // The interface shows the account at once, as it does after a real sign-in.
  await context.addInitScript(signedIn => {
    try {
      localStorage.setItem('kuralvizhi.session', JSON.stringify({ account: signedIn }))
    } catch {
      // A blank page has no storage.
    }
  }, account)
  return account
}
