// The editor lights its own paper and rail. This pass extends the desk around it.
window.typelightMaterial = `
precision highp float;
uniform sampler2D wood, relief;
uniform vec2 size, lamp, viewport;
uniform float scroll, day, power, scene, zoom, tick;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float falloff(vec2 v) { return 1. / (1. + dot(v,v)); }
float windowLight(vec2 uv) {
  float diagonal = uv.y + uv.x * .52 + scroll * .32;
  float stripe = sin(diagonal * 29. + lamp.x * 2.);
  return smoothstep(-.4,.8,stripe) * (1.-smoothstep(.2,1.3,diagonal));
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x / size.x, 1.-gl_FragCoord.y / size.y);
  vec2 p = uv * viewport;
  vec2 aspect = vec2(viewport.x/viewport.y,1.);
  vec2 pos = (uv - lamp)*aspect;
  vec2 tex = fract(((uv-.5)*aspect / (1.+.19*(zoom-1.)) + vec2(.5,.5+scroll))*.72);
  vec3 grain = texture2D(wood,tex).rgb;
  vec3 n = normalize((texture2D(relief,tex).rgb*2.-1.)*vec3(2.,-2.,1.));
  vec3 l = normalize(vec3(-pos,.45));
  float diffuse = max(dot(n,l),0.);
  float gloss = pow(max(dot(normalize(l+vec3(0.,0.,1.)),n),0.),26.);
  float pool = falloff(pos*2.15);
  float slats = windowLight(uv);
  float beam = pool*(.24+.62*diffuse+.17*gloss) + scene*slats*(.28+day*.22);
  vec3 hue = mix(vec3(1.,.81,.59),vec3(.8,.92,1.14),day);
  vec3 desk = vec3(.045,.041,.045)+grain*(.055+hue*beam*power);
  desk += vec3(.095,.064,.03)*pool + day*vec3(.025,.055,.09);
  vec3 c = desk;
  if (scene > .001) {
    // A few motes only where the slanting light catches them.
    vec2 cell = (p+vec2(tick*6.,tick*9.))/75.;
    float seed = hash(floor(cell));
    float speck = length(fract(cell)-vec2(seed,fract(seed*53.)));
    c += (.35*slats+.04)*smoothstep(.52,.98,seed)*(1.-smoothstep(.003,.027,speck));
    c = mix(desk,c,scene);
  }
  float vignette = smoothstep(.26,.83,length((uv-.5)*vec2(1.05,1.)));
  c *= 1.-.63*vignette;
  gl_FragColor = vec4(c+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}`;
