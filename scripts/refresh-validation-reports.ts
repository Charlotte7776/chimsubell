import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {evaluateExperiment} from '../src/validation/evaluation';
import type {EvidenceBundle,Experiment} from '../src/validation/schema';

// Rebuild derived reports only. Never recreate/overwrite original fixtures or
// historical observation data, and never invent real flood/non-flood labels.
const out=resolve(process.argv[2]??'');
if(!process.argv[2])throw new Error('A new report backup/output directory is required.');
await mkdir(out,{recursive:false});
const demoPath=resolve('public/data/validation-demo.json'),actualPath=resolve('public/data/validation-actual.json');
await copyFile(demoPath,resolve(out,'validation-demo-before.json'));await copyFile(actualPath,resolve(out,'validation-actual-before.json'));
const demo=JSON.parse(await readFile(demoPath,'utf8')),previous=JSON.parse(await readFile(actualPath,'utf8'));
if(previous.actual.labeled!==0||previous.routes?.length)throw new Error('Existing labelled real data detected; rebuild with its original bundle, not an empty placeholder.');
const actualBundle:EvidenceBundle={version:'rainpath-evidence-v1',generatedAt:new Date().toISOString(),records:[],files:previous.ingestion.files,rejected:[],warnings:previous.ingestion.warnings};
const actualExperiment:Experiment={version:1,title:previous.title,cutoff:previous.cutoff,frozenAt:previous.frozenAt,trainEventIds:previous.split.train,testEventIds:previous.split.test,lookbackMinutes:60,routeCases:[],
  samples:previous.details.map((row:any)=>({eventId:row.eventId,areaId:row.areaId,at:row.at,location:row.location}))};
const nextDemo={...demo,report:evaluateExperiment(demo.bundle,demo.experiment)},nextActual=evaluateExperiment(actualBundle,actualExperiment);
await writeFile(resolve(out,'validation-demo.json'),JSON.stringify(nextDemo,null,2)+'\n',{flag:'wx'});
await writeFile(resolve(out,'validation-actual.json'),JSON.stringify(nextActual,null,2)+'\n',{flag:'wx'});
await writeFile(demoPath,JSON.stringify(nextDemo,null,2)+'\n');await writeFile(actualPath,JSON.stringify(nextActual,null,2)+'\n');
console.log(JSON.stringify({realLabels:nextActual.actual.labeled,realAccuracy:nextActual.actual.recall,readiness:nextActual.readiness,syntheticOnly:nextDemo.report.actual.labeled===0,originalSourceFilesChanged:false},null,2));
