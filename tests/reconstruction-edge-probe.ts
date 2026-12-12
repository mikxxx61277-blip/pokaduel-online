// Independent synthetic runtime probe. NOT the private POKADUEL function.
Deno.serve(async (req: Request) => {
  const reply=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  if(req.method!=="POST")return reply(405,{error:"METHOD"});
  const authorization=req.headers.get("Authorization")||"";
  if(!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization))return reply(401,{error:"AUTH"});
  const base=new URL(Deno.env.get("SUPABASE_URL")||"http://invalid.invalid");
  if(base.protocol!=="http:"||!(/^(kong|supabase_kong_[a-zA-Z0-9_-]+|localhost|127\.0\.0\.1)$/.test(base.hostname)))return reply(503,{error:"LOCAL_ONLY"});
  const anon=Deno.env.get("SUPABASE_ANON_KEY");
  if(!anon)return reply(503,{error:"NO_LOCAL_KEY"});
  const response=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:anon,Authorization:authorization},redirect:"error"});
  if(!response.ok)return reply(401,{error:"AUTH"});
  const user=await response.json();
  if(!user.id||!user.email_confirmed_at||user.is_anonymous)return reply(403,{error:"VERIFIED"});
  return reply(200,{probe:"edge-local-v1",uid:user.id});
});
