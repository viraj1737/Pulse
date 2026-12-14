// The Android bridge installs one HTML file, including on older APKs.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const project = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(project, 'public', name), 'utf8');
const write = (name, content) => fs.writeFileSync(path.join(project, name), content);
const template = read('index.html');
const css = read('ledger.css'), js = read('ledger.js');
const assistant = read('assistant.js');
const build = createHash('sha256').update(template).update(css).update(assistant).update(js).digest('hex').slice(0,16);
const bundle = template
  .replace('</head>', '<meta name="pulse-build" content="'+build+'">\n</head>')
  .replace('<link rel="stylesheet" href="ledger.css" />', () => '<style>'+css+'</style>')
  .replace('<script src="assistant.js" defer></script>', () => '<script>'+assistant+'</script>')
  .replace('<script src="ledger.js" defer></script>', () => '<script>'+js+'</script>');
write('public/app.html', bundle);
write('www/index.html', bundle);
write('extension/app.html', template);
for (const dir of ['www','extension']) {
  write(dir+'/assistant.js', assistant);
  write(dir+'/ledger.js', js);
  write(dir+'/ledger.css', css);
}
write('www/sw.js', read('sw.js'));
