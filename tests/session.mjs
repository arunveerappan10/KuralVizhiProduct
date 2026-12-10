// Signs a browser context in with a demonstration account. The server sets the session cookie,
// which the context shares with its pages. Accounts are listed in src/auth/accounts.ts.
export async function signIn(context, accountId, base = process.env.TEST_BASE_URL || 'http://localhost:3000') {
  const origin = new URL(base).origin
  const response = await context.request.post(origin + '/api/session', { data: { accountId }, headers: { origin } })
  if (!response.ok()) throw new Error('Could not sign in as ' + accountId + ': HTTP ' + response.status())
  // The interface shows the account at once, as it does after a real sign-in.
  await context.addInitScript(id => {
    try {
      localStorage.setItem('kuralvizhi.session', JSON.stringify({ accountId: id }))
    } catch {
      // A blank page has no storage.
    }
  }, accountId)
}
