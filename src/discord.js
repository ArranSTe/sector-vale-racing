// Public, unauthenticated Discord data. Do not expose individual member details.
export const discordGuildId='1574173194804404234';
export const discordWidgetAPI=`https://discord.com/api/guilds/${discordGuildId}/widget.json`;
export function safeDiscordInvite(value){
 try{
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
  if((url.hostname==='discord.gg'&&/^\/[\w-]+\/?$/.test(url.pathname))||(url.hostname==='discord.com'&&/^\/invite\/[\w-]+\/?$/.test(url.pathname)))return url.origin+url.pathname;
 }catch{}
 return null;
}
export function parseDiscordWidget(data){
 if(data?.id!==discordGuildId||!Number.isInteger(data.presence_count)||data.presence_count<0)throw new Error('Invalid Discord server data');
 return {online:data.presence_count,invite:safeDiscordInvite(data.instant_invite)};
}
export async function fetchDiscordWidget(fetcher=fetch,timeout=8000){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeout);
 try{
  const response=await fetcher(discordWidgetAPI,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw new Error('Discord server details unavailable');
  return parseDiscordWidget(await response.json());
 }finally{clearTimeout(timer)}
}
export function discordCardHTML(state,escapeHTML){
 const {status,online,invite}=state;
 const safeInvite=safeDiscordInvite(invite);
 const availability=status==='ready'?`<span class="discord-online"><span aria-hidden="true" class="discord-dot"></span>${online} ${online===1?'member':'members'} online</span>`:status==='loading'?'<span class="discord-online">Checking server status…</span>':'<span class="discord-online">Live status unavailable</span>';
 const join=safeInvite?`<a class="button discord-join" href="${escapeHTML(safeInvite)}" target="_blank" rel="noopener noreferrer">Join Discord ↗</a>`:status==='loading'?'':`<p class="discord-invite-note">${status==='ready'?'The server has not published an invite yet.':'Discord details could not be loaded. Please try again.'}</p><button type="button" class="discord-retry" data-click="discord-retry">Try again</button>`;
 return `<div class="discord-card-heading"><span class="discord-wordmark">DISCORD</span><span class="discord-server-name">Sector Vale Racing</span></div><div class="discord-card-body">${availability}${join}</div>`;
}
