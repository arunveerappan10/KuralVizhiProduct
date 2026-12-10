// Signs a browser context in with a demonstration account before each page loads.
// Accounts are listed in src/auth/accounts.ts.
export async function signIn(context, accountId) {
  await context.addInitScript(id => {
    try {
      localStorage.setItem('kuralvizhi.session', JSON.stringify({ accountId: id }))
    } catch {
      // A blank page has no storage.
    }
  }, accountId)
}
