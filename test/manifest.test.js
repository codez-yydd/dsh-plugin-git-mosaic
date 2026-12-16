import assert from 'node:assert/strict'
import { access, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

test('publishable bundle manifest, patch, resources and display metadata are complete', async () => {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-plugin-git-mosaic')
  assert.notEqual(pkg.private, true, 'published package must not enable private: true')
  assert.equal(pkg.publishConfig, undefined)
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.main, './host.js')
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.3')
  assert.equal(pkg.dsh.bundle.patch, './git-mosaic.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  for (const field of ['host.js', 'client.js', 'git-mosaic.yml', 'icon.svg', 'README.md', 'LICENSE', 'lib', 'locale', 'docs']) {
    assert.ok(pkg.files.includes(field), `files must include ${field}`)
    await access(join(root, field))
  }
  assert.ok(pkg.files.includes('lib'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'))
  const patch = await readFile(join(root, 'git-mosaic.yml'), 'utf8')
  assert.match(patch, /- id: git-mosaic/)
  assert.match(patch, /name: dsh-plugin-git-mosaic/)

  const locales = {}
  for (const locale of ['en', 'zh']) {
    const data = JSON.parse(await readFile(join(root, 'locale', locale + '.json'), 'utf8'))
    assert.equal(typeof data.meta.title, 'string')
    assert.ok(data.meta.title.length > 0)
    assert.equal(typeof data.meta.description, 'string')
    assert.ok(data.meta.description.length > 80)
    locales[locale] = data
  }
  assert.equal(locales.en.meta.title, 'Git Mosaic')
  assert.equal(locales.zh.meta.title, 'Git Mosaic')

  const icon = await readFile(join(root, 'icon.svg'), 'utf8')
  assert.match(icon, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="36" height="36" viewBox="0 0 36 36"/)
  assert.doesNotMatch(icon, /<script|<style|<text|<image|foreignObject|\son\w+=/i)
  assert.ok((await stat(join(root, 'icon.svg'))).size < 256 * 1024)
})
