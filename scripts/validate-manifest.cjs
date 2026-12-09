// Offline manifest check with the same validator the Forge CLI uses.
const { validate } = require('@forge/manifest');
(async () => {
  const r = await validate(false, process.argv[2] || 'manifest.yml');
  console.log(JSON.stringify({ success: r.success, errors: (r.errors || []).map((e) => ({ message: e.message, reference: e.reference, level: e.level })) }, null, 2));
})();
