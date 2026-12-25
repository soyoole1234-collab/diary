// Builds a clickable design preview from the real site: node test/preview.mjs <out folder>
// Only the server is fake. It lives in the page's memory, so nothing typed is kept.
import assert from 'node:assert/strict'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
const root = new URL('..', import.meta.url).pathname
const out = process.argv[2]
for (const name of ['index.html', 'privacy.html', 'app.js', 'crypto.js', 'design']) await cp(join(root, name), join(out, name), { recursive: true })

async function edit(name, ...pairs) {
  let text = await readFile(join(out, name), 'utf8')
  for (const [from, to] of pairs) {
    assert.ok(text.match(from), `${name}: ${from}`)
    text = text.replace(from, to)
  }
  await writeFile(join(out, name), text)
}
await edit('index.html',
  [/<!doctype html>/, '<!DOCTYPE html>'],
  [/<!-- Supabase[^]*?-->\n<meta http-equiv[^>]*>\n/, ''],
  [/<title>.*<\/title>/, `<title>다이어리 미리보기</title>
<meta name="claude:search" content="웹 다이어리 사이트의 디자인 미리보기. 첫 화면, 가입, 월간 달력, 글 쓰는 칸을 눌러보고 여러 디자인을 바꿔 볼 수 있다. 쓴 글은 저장되지 않는다.">`],
  [/<script src="design\/apply.js">/, '<script src="fake-server.js"></script>\n$&'],
  [/<script src="vendor\/supabase.js" defer><\/script>\n/, ''],
  [/<body>/, '$&\n<p class="help" style="text-align:center;margin-bottom:1rem">디자인 미리보기입니다. 쓴 글은 저장되지 않습니다.</p>'])
await edit('app.js', [/const here = .*/, "const here = location.href.split('#')[0]"])

function fakeServer() {
  for (const name of ['localStorage', 'sessionStorage']) {
    try { window[name].getItem('') } catch { Object.defineProperty(window, name, { value: { clear() {} } }) }
  }
  const now = new Date()
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-`
  const sample = '아침에 창문을 여니 눈이 쌓여 있었다.\n\n점심을 먹고 새 다이어리를 골랐다. 생각보다 더 마음에 든다.\n\n내일은 일찍 일어나서 산책을 해야지.'
  const entries = new Map([2, 3, 6, 9, 10, 14, 17, 21, 22].map((d) => [month + String(d).padStart(2, '0'), null]))
  const ok = (data = null) => Promise.resolve({ data, error: null })
  const user = { id: 'preview', email: 'preview@example.com' }
  const body = async (day) => {
    if (!entries.has(day)) return null
    const c = await import('./crypto.js')
    return { body: entries.get(day) ?? await c.encryptText(await c.importKey(c.fromBase64(sessionStorage.diaryKey)), sample) }
  }
  let keys = null
  window.supabase = { createClient: () => ({
    auth: {
      getSession: () => ok({ session: null }), getUser: () => ok({ user }), signOut: () => ok(),
      signUp: () => ok({ session: { user } }), signInWithPassword: () => { keys = null; return ok({}) }, resetPasswordForEmail: () => ok(),
    },
    rpc: () => ok(),
    from: (table) => table === 'keys'
      ? { select: () => ({ maybeSingle: () => ok(keys) }), insert: (row) => ok(void (keys = row)), update: () => ({ eq: () => ok() }) }
      : {
          select: () => ({ gte: () => ({ lte: () => ok([...entries.keys()].map((day) => ({ day }))) }), eq: (_, day) => ({ maybeSingle: async () => ok(await body(day)) }) }),
          upsert: (row) => ok(void entries.set(row.day, row.body)),
          delete: () => ({ eq: (_, day) => ok(void entries.delete(day)) }),
        },
  }) }
  addEventListener('DOMContentLoaded', () => {
    document.getElementById('email').value = user.email
    document.getElementById('password').value = 'preview-only'
    document.getElementById('agree').checked = true
  })
}
await writeFile(join(out, 'fake-server.js'), `(${fakeServer})()\n`)
