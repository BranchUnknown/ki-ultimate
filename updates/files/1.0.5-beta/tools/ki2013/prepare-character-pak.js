'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {extractPak, listPak} = require('./extract-pak');

async function prepareCharacterPak(file, output, log = console.log) {
 file = path.resolve(file);
 const count = await extractPak(file, output);
 log('Extracted ' + count + ' entries from ' + path.basename(file) + '.');
 const split = /^split_char_([a-z_]+)\d*\.pak$/i.exec(path.basename(file));
 if (!split) return;
 const character = split[1].toLowerCase(), inputDir = path.dirname(file);
 const companions = path.join(output, '_companions');
 const archives = fs.readdirSync(inputDir,{withFileTypes:true}).filter(entry => entry.isFile()).map(entry => entry.name);
 const characterToken = new RegExp('(?:^|[^a-z])' + character + '(?:[^a-z]|$)', 'i');
 const attachedName = new RegExp('(?:^|/)' + character + '(?:commandlist|movelist|instinctmodeeffects)', 'i');
 const splitFiles = new RegExp('^split_char_' + character + '\\d*\\.pak$', 'i');
 for (const name of archives.filter(name => splitFiles.test(name) || /^global\.pak$/i.test(name))) {
  const archive = path.join(inputDir,name);
  if (archive.toLowerCase() === file.toLowerCase()) continue;
  const global = /^global\.pak$/i.test(name);
  // GLOBAL can include over a gigabyte of shared art. Stage only files whose path identifies this fighter.
  // Some command-list and effect names append words directly after the fighter name.
  const match = entry => !global || characterToken.test(entry.filename) ||
   attachedName.test(entry.filename);
  try {
   if (!listPak(archive).some(match)) continue;
   fs.mkdirSync(companions,{recursive:true});
   const amount = await extractPak(archive, path.join(companions,path.basename(name,path.extname(name))), match);
   log('Staged ' + amount + ' companion entries from ' + name + '.');
  } catch (error) {
   log('Skipping companion ' + name + ': ' + error.message);
  }
 }
}

module.exports = {prepareCharacterPak};
