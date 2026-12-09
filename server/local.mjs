import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api } from './api.mjs';

export const root = fileURLToPath(new URL('../',import.meta.url));
const publicDir=resolve(root,'public');
const catalog=JSON.parse(readFileSync(resolve(publicDir,'katalog/katalog.json')));
export const types={'.html':'text/html; charset=utf-8','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json'};
export function connect(filename) {
  if(filename!==':memory:')mkdirSync(dirname(filename),{recursive:true});
  const sqlite=new DatabaseSync(filename);
  sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS migrations (tag TEXT PRIMARY KEY)');
  const migrations=JSON.parse(readFileSync(resolve(root,'drizzle/meta/_journal.json'))).entries;
  for(const {tag} of migrations){
    sqlite.exec('BEGIN IMMEDIATE');
    try{
      if(!sqlite.prepare('SELECT tag FROM migrations WHERE tag=?').get(tag)){
        sqlite.exec(readFileSync(resolve(root,'drizzle',tag+'.sql'),'utf8'));
        sqlite.prepare('INSERT INTO migrations VALUES(?)').run(tag);
      }
      sqlite.exec('COMMIT');
    }catch(e){sqlite.exec('ROLLBACK');throw e}
  }
  return {
    prepare(sql){const s=sqlite.prepare(sql);return {bind(...args){return {
      first:()=>s.get(...args) || null,all:()=>({results:s.all(...args)}),run:()=>({meta:s.run(...args)})
    }}}},
    batch(statements){sqlite.exec('BEGIN');try{const results=statements.map(s=>s.run());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}},
    close(){sqlite.close()}
  };
}
export function app(request,env){
  const pathname=new URL(request.url).pathname;
  if(pathname.startsWith('/api/'))return api(request,env,catalog);
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405});
  const target=resolve(publicDir,'.'+(pathname==='/'?'/index.html':pathname==='/admin'||pathname==='/admin/'?'/admin.html':pathname));
  if(!target.startsWith(publicDir+sep)||!existsSync(target)||!statSync(target).isFile())return new Response(null,{status:404});
  return new Response(request.method==='HEAD'?null:readFileSync(target),{headers:{'Content-Type':types[extname(target)]||'application/octet-stream','X-Content-Type-Options':'nosniff'}});
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const demo=process.argv.includes('--demo'), port=Number(process.env.PORT||4173);
  const env={...process.env,BOOKING_DEMO:demo?'1':'0',DB:connect(process.env.DB_PATH || resolve(root,'data',demo?'demo.sqlite':'bookings.sqlite'))};
  if(demo && !env.ADMIN_KEY){env.ADMIN_KEY=crypto.randomUUID();console.log('Kunci admin demo untuk sesi lokal ini:',env.ADMIN_KEY)}
  http.createServer(async(req,res)=>{
    try{
      const parts=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>2097152){res.writeHead(413);res.end();return}parts.push(chunk)}
      const response=await app(new Request(new URL(req.url,'http://localhost'),{method:req.method,headers:req.headers,...(parts.length&&{body:Buffer.concat(parts)})}),env);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(500);res.end('Server sedang terkendala.')}
  }).listen(port,'127.0.0.1',()=>console.log('Sela Main tersedia di http://127.0.0.1:'+port));
}
