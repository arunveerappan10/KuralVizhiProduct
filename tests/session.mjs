// Signs a browser context in. The server sets the session cookie, which the context shares with its pages.
// The demonstration accounts are listed in src/auth/accounts.ts. The sample accounts open with one click, and the
// school's other people sign in with their mobile number and the demo PIN 123456.
export const signIn = (context, accountId, base) => start(context, { accountId }, accountId, base)

export const signInWithPin = (context, phone, pin = '123456', base) => start(context, { phone, pin }, '+91 ' + phone, base)

async function start(context, data, who, base = process.env.TEST_BASE_URL || 'http://localhost:3000') {
  const origin = new URL(base).origin
  const response = await context.request.post(origin + '/api/session', { data, headers: { origin } })
  if (!response.ok()) throw new Error('Could not sign in as ' + who + ': HTTP ' + response.status())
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
