import express from 'express';
import {once} from 'node:events';
import {resolve} from 'node:path';
const app=express();
app.use((_req,res,next)=>{res.set({'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'",'Permissions-Policy':'geolocation=(),camera=(),microphone=()','Cache-Control':'no-store'});next();});
app.use('/api',(_req,res)=>res.status(503).json({message:'Isolated validation UI: provider APIs are disabled'}));
app.use(express.static(resolve('dist')));
app.get('/validation',(_req,res)=>res.sendFile(resolve('dist/index.html')));
const server=app.listen(0,'127.0.0.1');await once(server,'listening');console.log(JSON.stringify({origin:`http://127.0.0.1:${(server.address() as any).port}`,externalProviderCalls:0,validationOnly:true}));
