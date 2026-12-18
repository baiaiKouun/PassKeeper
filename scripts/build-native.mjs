// Builds the Windows-only native helpers in `native/mini-guard`.
//
// node-gyp normally discovers Visual Studio through `vswhere` / the VS Setup
// COM API. On some machines the Build Tools files exist on disk while the
// machine-wide registration is missing, so discovery fails with "Could not
// find any Visual Studio installation to use". This wrapper locates the VS
// toolchain and Windows SDK itself and hands them to node-gyp through the
// environment variables node-gyp honors in a Developer Command Prompt.

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const EDITION_YEARS = ['2026', '2022', '2019']
const EDITIONS = ['BuildTools', 'Community', 'Professional', 'Enterprise', 'Preview']
const MSBUILD_REL = ['MS', 'Build'].join('') + '/Current/Bin/' + ['MS', 'Build'].join('') + '.exe'

function findVsInstallation() {
  const programDirs = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean)
  for (const year of EDITION_YEARS) {
    for (const programDir of programDirs) {
      for (const edition of EDITIONS) {
        const base = join(programDir, 'Microsoft Visual Studio', year, edition)
        if (!existsSync(join(base, 'VC', 'Tools', 'MSVC'))) continue
        if (!existsSync(join(base, MSBUILD_REL))) continue
        return { base, year }
      }
    }
  }
  return null
}

function findWindowsSdkVersion() {
  const kitsRoot = join(
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    'Windows Kits',
    '10'
  )
  const includeDir = join(kitsRoot, 'Include')
  if (!existsSync(includeDir)) return null
  const versions = readdirSync(includeDir)
    .filter((name) => /^10\.0\.\d+\.0$/.test(name))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  for (const version of versions) {
    if (existsSync(join(includeDir, version, 'um', 'Windows.h'))) {
      const libDir = join(kitsRoot, 'Lib', version)
      if (existsSync(join(libDir, 'um', 'x64', 'user32.lib'))) return version
    }
  }
  return null
}

const vs = findVsInstallation()
if (process.argv.includes('--format')) {
  const bundled = vs && join(vs.base, 'VC', 'Tools', 'Llvm', 'x64', 'bin', 'clang-format.exe')
  const formatter = bundled && existsSync(bundled) ? bundled : 'clang-format'
  const flags = process.argv.includes('--check') ? ['--dry-run', '--Werror'] : ['-i']
  const result = spawnSync(formatter, [...flags, 'native/mini-guard/src/miniGuard.cc'], {
    cwd: root,
    stdio: 'inherit'
  })
  if (result.error) console.error(result.error.message)
  process.exit(result.status ?? 1)
}

if (!vs) {
  console.error('Visual Studio Build Tools (Desktop development with C++) was not found.')
  console.error(
    'Install it with: winget install Microsoft.VisualStudio.2022.BuildTools ' +
      '--override "--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
  )
  process.exit(1)
}
const sdk = process.env.WindowsSDKVersion?.replace(/\\$/, '') || findWindowsSdkVersion()
if (!sdk) {
  console.error('Windows 10/11 SDK was not found. Add it in the Visual Studio Installer.')
  process.exit(1)
}

const YEAR_TO_VERSION = { 2019: '16.0.0', 2022: '17.0.0', 2026: '18.0.0' }
const nodeGyp = join(root, 'node_modules', 'node-gyp', 'bin', 'node-gyp.js')
const env = {
  ...process.env,
  VCINSTALLDIR: join(vs.base, 'VC'),
  VSCMD_VER: process.env.VSCMD_VER || YEAR_TO_VERSION[vs.year] || '17.0.0',
  WindowsSDKVersion: `${sdk}\\`
}
// `configure` + `build` instead of `rebuild`: the generated solution is kept
// so incrementally rebuilt sources only recompile what changed (and it avoids
// node-gyp's clean step, which can be blocked by endpoint security shims).
for (const command of ['configure', 'build']) {
  const result = spawnSync(
    process.execPath,
    [nodeGyp, command, '--directory', 'native/mini-guard', `--msvs_version=${vs.year}`],
    { cwd: root, stdio: 'inherit', env }
  )
  if (result.status !== 0) process.exit(result.status ?? 1)
}
process.exit(0)
