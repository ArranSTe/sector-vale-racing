import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateRegistration} from '../src/registration.js';

const file=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const start=file.indexOf("root.addEventListener('submit'");
const end=file.indexOf("root.addEventListener('change'",start);
const handlerCode=file.slice(start,end);
const fields={forename:'Test',surname:'Driver',email:'driver@example.test',password:'NotARealPassword1',category:'GT4',experience:'Beginner',privacy_acknowledged:'on',regulations_accepted:'on'};

async function submit({registerOK=true,loginOK=true,kind='register'}={}){
 const trace=[];
 let handler;
 const root={addEventListener(type,fn){assert.equal(type,'submit');handler=fn}};
 const formData=class {constructor(){return Object.entries(fields)}};
 const fetch=async(url,options)=>{
   trace.push('create-account');
   assert.match(url,/\/functions\/v1\/register-driver$/);
   const body=JSON.parse(options.body);
   assert.equal(body.email,fields.email);
   return {ok:registerOK,json:async()=>registerOK?{success:true}:{error:'Registration failed'}};
 };
 const db={auth:{signInWithPassword:async()=>{trace.push('sign-in');return loginOK?{error:null}:{error:new Error('Sign in failed')}}}};
 const refresh=async()=>{trace.push('refresh');return true};
 const go=route=>trace.push('route:'+route);
 const toast=message=>trace.push('toast:'+message);
 new Function('root','FormData','validateRegistration','fetch','url','key','edgeKey','db','go','refresh','toast','settings',handlerCode)
   (root,formData,validateRegistration,fetch,'https://example.supabase.co','public-key','edge-key',db,go,refresh,toast,{policy_version:1});
 const button={disabled:false,textContent:'Register'};
 const form={dataset:{form:kind},querySelector:s=>s==='button[type="submit"]'?button:null,setAttribute(){},removeAttribute(){}};
 await handler({target:form,preventDefault(){}});
 assert.equal(button.disabled,false);
 return trace;
}

test('successful signup creates and signs in before sending the driver to the Discord welcome screen',async()=>{
 const trace=await submit();
 assert.deepEqual(trace.slice(0,4),['create-account','sign-in','route:discord-welcome','refresh']);
 assert.ok(!trace.includes('route:dashboard'));
});
test('failed signup leaves the driver on registration and does not send them to Discord',async()=>{
 const trace=await submit({registerOK:false});
 assert.deepEqual(trace,['create-account','toast:Registration failed']);
});
test('new account can still access Discord if automatic sign-in fails',async()=>{
 const trace=await submit({loginOK:false});
 assert.deepEqual(trace.slice(0,3),['create-account','sign-in','route:discord-welcome']);
 assert.match(trace[3],/Join Discord, then sign in/);
});
test('ordinary sign-in still goes to the driver dashboard rather than Discord',async()=>{
 const trace=await submit({kind:'login'});
 assert.deepEqual(trace,['sign-in','refresh','route:dashboard']);
});
