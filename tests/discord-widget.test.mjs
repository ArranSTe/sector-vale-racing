import test from 'node:test';
import assert from 'node:assert/strict';
import {discordGuildId,discordWidgetAPI,safeDiscordInvite,parseDiscordWidget,fetchDiscordWidget,discordCardHTML} from '../src/discord.js';
import {escapeHTML} from '../src/domain.js';
test('widget response renders actual presence and a valid join link, without showing member names',async()=>{
 const state=await fetchDiscordWidget(async(url,options)=>{
  assert.equal(url,discordWidgetAPI);assert.equal(options.credentials,'omit');
  return {ok:true,json:async()=>({id:discordGuildId,presence_count:7,instant_invite:'https://discord.gg/ABC123',members:[{username:'Private name'}]})};
 });
 const html=discordCardHTML({status:'ready',...state},escapeHTML);
 assert.match(html,/7 members online/);assert.match(html,/href="https:\/\/discord.gg\/ABC123"/);assert.doesNotMatch(html,/Private name/);
});
test('no invite, failed requests and zero members have honest non-loading states',()=>{
 const state=parseDiscordWidget({id:discordGuildId,presence_count:0,instant_invite:null});
 const html=discordCardHTML({status:'ready',...state},escapeHTML);
 assert.match(html,/0 members online/);assert.match(html,/not published an invite yet/);assert.doesNotMatch(html,/Join Discord ↗|Checking server status/);
 assert.match(discordCardHTML({status:'error'},escapeHTML),/Live status unavailable/);
 assert.match(discordCardHTML({status:'error'},escapeHTML),/Try again/);
});
test('only real Discord invite URLs and matching server data are accepted',()=>{
 for(const value of ['javascript:alert(1)','https://discord.gg.evil.test/a','https://discord.com/channels/123','https://discord.gg@evil.test/a','http://discord.gg/a'])assert.equal(safeDiscordInvite(value),null);
 assert.equal(safeDiscordInvite('https://discord.com/invite/code'),'https://discord.com/invite/code');
 assert.throws(()=>parseDiscordWidget({id:'wrong',presence_count:2}));
});
test('a timeout or non-OK response rejects rather than leaving a loading state',async()=>{
 await assert.rejects(fetchDiscordWidget(async()=>({ok:false})),/unavailable/);
 await assert.rejects(fetchDiscordWidget((url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted')))),10),/aborted/);
});
