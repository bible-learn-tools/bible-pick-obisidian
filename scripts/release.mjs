import {readFileSync,writeFileSync,copyFileSync,cpSync,mkdirSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
const manifest=JSON.parse(readFileSync('manifest.json','utf8'))
const zip=manifest.id+'-v'+manifest.version+'.zip'
execFileSync('zip',['-q','-X','../'+zip,...['main.js','styles.css','manifest.json','source.json'].map(f=>'bible-peek/'+f)],{cwd:'dist'})
const digest=createHash('sha256').update(readFileSync(zip)).digest('hex')
writeFileSync(zip+'.sha256',digest+'  '+zip+'\n')
const vault='test-vault'
mkdirSync(vault+'/.obsidian/plugins',{recursive:true})
cpSync('dist/bible-peek',vault+'/.obsidian/plugins/bible-peek',{recursive:true})
if(!existsSync(vault+'/.obsidian/community-plugins.json'))
  writeFileSync(vault+'/.obsidian/community-plugins.json','["bible-peek"]\n')
if(!existsSync(vault+'/示例笔记.md')) copyFileSync('示例笔记.md',vault+'/示例笔记.md')
console.log(zip,digest)
