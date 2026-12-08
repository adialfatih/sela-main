import { readdir, mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import { resolve, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const publicDir=resolve(root,'public'), dist=resolve(root,'dist');
const types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.json':'application/json'};
const assets={};
async function collect(dir){
  for(const f of await readdir(dir,{withFileTypes:true})){
    const path=resolve(dir,f.name);
    if(f.isDirectory()){await collect(path);continue}
    assets['/'+relative(publicDir,path)]=[types[extname(path)],(await readFile(path)).toString('base64')];
  }
}
await collect(publicDir);
const source=await readFile(resolve(root,'server/api.mjs'),'utf8');
const catalog=await readFile(resolve(publicDir,'katalog/katalog.json'),'utf8');
const worker=source+'\nconst catalog='+catalog+';\nconst files='+JSON.stringify(assets)+`;
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path.startsWith('/api/'))return api(request,env,catalog);
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
    const file=files[path==='/'?'/index.html':path==='/admin'||path==='/admin/'?'/admin.html':path];
    if(!file)return new Response(null,{status:404});
    return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(file[1]),c=>c.charCodeAt(0)),{headers:{'Content-Type':file[0],'X-Content-Type-Options':'nosniff'}});
  }
};`;
await mkdir(resolve(dist,'server'),{recursive:true});
await mkdir(resolve(dist,'.openai'),{recursive:true});
await writeFile(resolve(dist,'server/index.js'),worker);
await cp(resolve(root,'.openai/hosting.json'),resolve(dist,'.openai/hosting.json'));
await cp(resolve(root,'drizzle'),resolve(dist,'.openai/drizzle'),{recursive:true});
