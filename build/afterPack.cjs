// Writes the app icon into the packaged .exe. electron-builder skips that while
// `win.signAndEditExecutable` is false, which would leave Electron's icon on the
// installed app, its shortcuts and the taskbar.
// `resedit` comes with electron-builder, which uses it on the same file.
const { readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const ResEdit = require('resedit')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return

  const iconPath = await context.packager.getIconPath()
  if (!iconPath) throw new Error('afterPack: no icon configured (build.win.icon)')

  const exePath = join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`)
  const exe = ResEdit.NtExecutable.from(await readFile(exePath))
  const resources = ResEdit.NtExecutableResource.from(exe)
  const icons = ResEdit.Data.IconFile.from(await readFile(iconPath)).icons.map((i) => i.data)

  // Replace the group Windows picks for the exe (the first one), keeping its id.
  const [group] = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries)
  if (!group) throw new Error(`afterPack: ${exePath} has no icon to replace`)
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons)

  resources.outputResource(exe)
  await writeFile(exePath, Buffer.from(exe.generate()))
}
