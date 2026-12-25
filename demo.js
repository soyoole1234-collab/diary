// Stands in for Supabase until the site is connected, so every screen can be tried.
// It lives in the page's memory: nothing typed is sent or kept. README step 3 swaps it for the real library.
const supabase = (() => {
  const now = new Date()
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-`
  const sample = '아침에 창문을 여니 눈이 쌓여 있었다.\n\n점심을 먹고 새 다이어리를 골랐다. 생각보다 더 마음에 든다.\n\n내일은 일찍 일어나서 산책을 해야지.'
  const entries = new Map([2, 3, 6, 9, 10, 14, 17, 21, 22].map((d) => [month + String(d).padStart(2, '0'), null]))
  const ok = (data = null) => Promise.resolve({ data, error: null })
  const user = { id: 'demo', email: 'demo@example.com' }
  let keys = null

  const read = async (day) => {
    if (!entries.has(day)) return null
    const c = await import('./crypto.js')
    return { body: entries.get(day) ?? await c.encryptText(await c.importKey(c.fromBase64(sessionStorage.diaryKey)), sample) }
  }
  const tables = {
    keys: {
      select: () => ({ maybeSingle: () => ok(keys) }),
      insert: (row) => ok(void (keys = row)),
      update: () => ({ eq: () => ok() }),
    },
    entries: {
      select: () => ({
        gte: () => ({ lte: () => ok([...entries.keys()].map((day) => ({ day }))) }),
        eq: (_, day) => ({ maybeSingle: async () => ok(await read(day)) }),
      }),
      upsert: (row) => ok(void entries.set(row.day, row.body)),
      delete: () => ({ eq: (_, day) => ok(void entries.delete(day)) }),
    },
  }
  const auth = {
    getSession: () => ok({ session: null }),
    getUser: () => ok({ user }),
    signUp: () => ok({ session: { user } }),
    signInWithPassword: () => { keys = null; return ok({}) },
    resetPasswordForEmail: () => ok(),
    signOut: () => ok(),
  }

  const banner = document.createElement('p')
  banner.className = 'notice'
  banner.textContent = '꾸미는 중인 체험판입니다. 쓴 글은 저장되지 않으니 진짜 일기는 쓰지 마세요.'
  document.body.prepend(banner)
  document.getElementById('email').value = user.email
  document.getElementById('password').value = 'demo-only-password'
  document.getElementById('agree').checked = true

  return { createClient: () => ({ auth, from: (name) => tables[name], rpc: () => ok() }) }
})()
