// Gives Copper.exe its own icon and name.
const fs = require('fs');
const path = require('path');
(async () => {
  const R = await import('resedit');
  const PE = await import('pe-library').catch(() => R);

  const NtExecutable = R.NtExecutable || PE.NtExecutable;
  const NtRes = R.NtExecutableResource || PE.NtExecutableResource;

  const file = process.argv[2];
  const exe = NtExecutable.from(fs.readFileSync(file), { ignoreCert: true });
  const res = NtRes.from(exe);
  const v = require('../package.json').version;

  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '../resources/icon.ico')));
  const g = R.Resource.IconGroupEntry.fromEntries(res.entries)[0];
  R.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    g.id,
    g.lang,
    ico.icons.map(i => i.data),
  );
  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [a, b, c] = v.split('.').map(Number);
  vi.setFileVersion(a, b, c, 0, 1033);
  vi.setProductVersion(a, b, c, 0, 1033);
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      ProductName: 'Copper',
      FileDescription: 'Copper',
      CompanyName: 'David Shapsis',
      InternalName: 'Copper',
      OriginalFilename: 'Copper.exe',
      LegalCopyright: '',
    },
  );
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
  console.log('branded');
})().catch(e => {
  console.error(e);
  process.exit(1);
});
