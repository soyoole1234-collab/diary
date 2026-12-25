import test from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../crypto.js'

test('본인 비밀번호로만 열린다', async () => {
  const mine = await c.fromPassword('Me@Example.com ', '비밀번호열글자이상')
  const again = await c.fromPassword('me@example.com', '비밀번호열글자이상'.normalize('NFD'))
  const other = await c.fromPassword('me@example.com', '비밀번호열글자이하')
  const locked = await c.encryptText(mine.key, '오늘의 비밀 🔒')
  assert.equal(await c.decryptText(again.key, locked), '오늘의 비밀 🔒')
  await assert.rejects(c.decryptText(other.key, locked))
  assert.equal(mine.login, again.login)
})

test('서버로 가는 로그인 값으로는 열 수 없다', async () => {
  const { login, key } = await c.fromPassword('me@example.com', '비밀번호열글자이상')
  const locked = await c.encryptText(key, '비밀')
  await assert.rejects(c.decryptText(await c.importKey(c.fromBase64(login)), locked))
})

test('복구 코드는 띄어쓰기와 대소문자가 달라도 열린다', async () => {
  const code = c.newRecoveryCode()
  assert.match(code, /^([0-9A-F]{4}-){7}[0-9A-F]{4}$/)
  const locked = await c.encryptText(await c.fromRecoveryCode(code), '비밀')
  assert.equal(await c.decryptText(await c.fromRecoveryCode(code.toLowerCase().replaceAll('-', ' ')), locked), '비밀')
  await assert.rejects(c.decryptText(await c.fromRecoveryCode(c.newRecoveryCode()), locked))
})

test('가장 긴 글도 저장 한도 안에 들어간다', async () => {
  const { key } = await c.fromPassword('a@b.c', 'x')
  const text = '가'.repeat(20_000)
  const locked = await c.encryptText(key, text)
  assert.ok(locked.length <= 120_000)
  assert.equal(await c.decryptText(key, locked), text)
})
