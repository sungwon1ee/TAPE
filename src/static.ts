/**
 * GLSL: what 8 mm tape gives when the heads find nothing to read. After captures of
 * blank Hi8 tape, but calmer: a fine grey grain smeared along each line, almost without
 * colour, crossed by a soft band where the heads change over.
 */
export const STATIC = /* glsl */ `
  float chance(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  // Dashes of uneven length: each starts sharply and trails off to the right.
  float dashes(float x,float line,float frame,float longest){
    float at=x*320./mix(2.5,longest,chance(vec2(line,frame+3.)))+chance(vec2(line+9.,frame))*60., t=fract(at);
    vec2 cell=vec2(floor(at)+frame*7.,line+frame*13.);
    return mix(chance(cell),chance(cell+vec2(1.,0.)),smoothstep(.55,1.,t));
  }
  // One line of snow, eased into the next so the lines do not show as separate stripes.
  float snow(vec2 uv,float frame,float longest){
    float at=uv.y*240.-.5, line=floor(at), t=smoothstep(.15,.85,at-line);
    return mix(dashes(uv.x,line,frame,longest),dashes(uv.x,line+1.,frame,longest),t);
  }
  vec3 tape(vec2 uv,float time){
    float frame=mod(floor(time*30.),89.), line=floor(uv.y*240.);
    // Three layers average out to a fine, even grain instead of hard black and white.
    float y=snow(uv,frame,3.5)*.45+snow(uv+vec2(0.,.31),frame+17.,6.)*.35+snow(uv+vec2(0.,.57),frame+41.,13.)*.2;
    y=smoothstep(.08,1.,y);
    // Slow, wide swells of brightness, as the tracking drifts.
    float swell=.8+.2*sin(uv.y*4.2-time*.9+sin(time*.43)*1.6);
    vec3 col=mix(vec3(.018,.02,.028),vec3(.4,.415,.45),y*y)*swell;
    // Only a breath of colour, cool above and neutral below.
    col*=mix(vec3(1.,1.,1.),vec3(.93,.99,1.1),smoothstep(0.,1.,uv.y+.18*sin(time*.6)));
    // Now and then a speck of missing oxide: a short white tick that trails off to the right.
    float seed=chance(vec2(line+31.,frame)), from=chance(vec2(line+57.,frame))*1.1-.05, run=(uv.x-from)/mix(.03,.16,chance(vec2(line+83.,frame)));
    col+=step(.982,seed)*step(0.,run)*exp(-3.2*max(run,0.))*vec3(.42,.43,.45);
    // A soft band where the heads change over creeps up the picture.
    float d=uv.y-fract(time*.09)*1.5+.25, band=exp(-d*d*260.);
    col=mix(col,vec3(.3,.31,.33)*(.35+.9*snow(uv,frame+63.,30.)),band*.6);
    return col;
  }
  // How much of the picture is lost: at 1 all of it, then a shrinking, ragged band that leaves by the bottom.
  float lost(vec2 uv,float time,float loss){
    float line=floor(uv.y*240.), frame=mod(floor(time*30.),89.);
    float rag=dashes(uv.x,line+700.,frame,26.)*.6+chance(vec2(line,frame+40.))*.4;
    return smoothstep(0.,.1,loss*1.9-.3-abs(uv.y-loss*.6)*2.+(rag-.5)*.5);
  }`;
