import * as T from 'three';

// Reflect the actual skyline, actors and lamps in the plane of the road. The
// atlas and the projective transform always update together, even when the
// reflection is rendered at half cadence.
export function makeLens(renderer: T.WebGLRenderer, scene: T.Scene) {
  // Keep linear radiance above 1 until the final film curve. Check the
  // supported sample counts for the attachment, not just MAX_SAMPLES.
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  // Direct rendering never uses this target. Asking the driver about
  // sample counts during startup can wait on unrelated environment draws.
  let maxSamples = hdr ? undefined : 4;
  const rtt = new T.WebGLRenderTarget(2, 2, {
      type: hdr ? T.HalfFloatType : T.UnsignedByteType,
      depthTexture: new T.DepthTexture(2, 2),
    }),
    reflection = new T.WebGLRenderTarget(2, 2);
  const bloom = new T.WebGLRenderTarget(2, 2, { depthBuffer: false });
  const mirror = new T.PerspectiveCamera(),
    axis = new T.Vector3(),
    temp = new T.Vector3(),
    matrix = new T.Matrix4();
  const surf = scene.userData.surface;
  surf.mirrorMap.value = reflection.texture;
  surf.mirrorMatrix.value = matrix;
  const hidden: T.Object3D[] = [];
  scene.traverse((obj) => {
    if (
      obj === scene.userData.road ||
      (obj as T.Mesh<T.PlaneGeometry>).geometry?.parameters?.width > 2000 ||
      (obj as T.Mesh<T.PlaneGeometry>).geometry?.parameters?.height === 0.18
    )
      hidden.push(obj);
  });
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    mat = (uniforms: Record<string, T.IUniform>, shader: string) =>
      new T.ShaderMaterial({
        uniforms,
        depthTest: false,
        depthWrite: false,
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'varying vec2 vUv; uniform vec2 stepPx; uniform sampler2D frame;\n' + shader,
      });
  const stepPx = { value: new T.Vector2() },
    frame = { value: rtt.texture };
  const threshold = mat(
    { stepPx, frame },
    `
   void main(){
     vec3 c=vec3(0.);
     for(int i=0;i<4;i++) {
       vec2 delta=vec2(float(i%2)-.5,float(i/2)-.5);
       vec3 p=texture2D(frame,vUv+delta*stepPx*2.).rgb;
       c+=min(p,vec3(2.2))*smoothstep(.44,1.08,max(p.r,max(p.g,p.b)));
     }
     gl_FragColor=vec4(c*.25,1.);
   }`,
  );
  const grade = mat(
    {
      stepPx,
      frame,
      depthMap: { value: rtt.depthTexture },
      gradeFx: { value: 1 },
      focus: { value: 0 },
      blurred: { value: bloom.texture },
      sunUv: { value: new T.Vector3() },
      speed: { value: 0 },
      storm: { value: 0 },
      clock: { value: 0 },
      night: { value: 0 },
    },
    `
   uniform sampler2D blurred, depthMap;
   uniform float gradeFx,focus; uniform vec3 sunUv;
   float depthAt(vec2 p){return .075/(1.000042-texture2D(depthMap,p).r);}
   uniform float speed,storm,clock,night;
   float random(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
   void main() {
     vec2 uv=vUv, d=uv-vec2(.50,.56);
     float falloff=dot(d,d);
     vec3 c=clamp(texture2D(frame,uv).rgb,0.,40.);
     // Keep center of vision sharp during acceleration.
     if(speed>0.01){
       vec2 v=d*speed*falloff*.050;
       for(int i=1;i<5;i++)c+=texture2D(frame,uv-v*float(i)*.25).rgb;
       c*=.2;
     }
     vec3 glow=vec3(0.);
     for(int j=0;j<12;j++){
       float a=float(j)*2.4;
       float rad=3.5+float(j)*1.33;
       vec2 o=stepPx*vec2(cos(a),sin(a))*rad;
       glow+=texture2D(blurred,uv+o).rgb;
     }
     float z=depthAt(uv);
     // Optical separation in photo mode only. Refuse samples on the
     // near side of a silhouette to keep people and body panels sharp.
     if(focus>0.&&z>focus*1.33){
       vec3 sum=c;float w=1.;
       float coc=clamp(1.-focus*1.33/z,0.,1.)*min(4.1,2.9/(1000.*stepPx.y));
       for(int i=0;i<14;i++){
          float a=2.4*float(i);
          vec2 tap=uv+stepPx*vec2(cos(a),sin(a))*sqrt(float(i+1)/14.)*coc;
          float match=smoothstep(.55,.9,depthAt(tap)/z);
          sum+=texture2D(frame,tap).rgb*match;w+=match;
       }
       c=sum/w;
     }
     float contact=0.;
     if(z<96.){
       for(int i=0;i<10;i++){
         float angle=float(i)*2.4+.87*random(gl_FragCoord.xy);
         vec2 offset=vec2(cos(angle),sin(angle))*stepPx*clamp((17.+float(i)*12.)/z,1.,32.);
         float a=z-depthAt(uv+offset),b=z-depthAt(uv-offset);
         float gradient=max(.0,min(a,b)+.42*max(a,b));
         contact+=smoothstep(.006,.096,gradient)*(1.-smoothstep(.23,1.28,max(a,b)));
       }
     }
     c*=1.-contact*.063;
     // Gentle filmic toe with a cool sky fill and warmer direct sun.
     vec3 negative=max(vec3(0.),c);
     float diffuse=dot(negative,vec3(.2126,.7152,.0722));
     float wide=gradeFx*(1.-night)*(1.-storm*.68);
     vec3 gold=mix(vec3(.74,.87,.99),vec3(1.12,1.02,.90),smoothstep(.035,.41,diffuse));
     c*=mix(vec3(1.),gold,wide);
     if(z>85.)c=mix(c,c*vec3(1.12,.94,.79),wide*smoothstep(85.,540.,z)*.91);
     // Soft separation of warm direct light from cool open shade.
     float shadow=1.-smoothstep(.02,.35,dot(c,vec3(.2126,.7152,.0722)));
     c*=mix(vec3(1.035,1.014,1.0),vec3(.91,.965,1.016),shadow*gradeFx);
     c+=glow*(.005+night*.007);
     c=mix(c,c*vec3(.69,.86,1.07)+vec3(.007,.014,.025),storm*.72);
     float l=dot(c,vec3(.2126,.7152,.0722));
     c=mix(vec3(l),c,mix(.95,.81,gradeFx)-.02*storm);
     c=max(c,vec3(0.));
     c=pow(c,vec3(1.082,1.084,1.086))*vec3(1.008,1.024,1.03);
     c+=vec3(.0015,.0024,.0033);
     c=mix(c, c*(1.+.21*c)/(1.+c*.47),gradeFx*.68);
     // The sun is a sky pixel. Fade veiling glare behind roofs, trees and the horizon.
     if(sunUv.z>0.){
       vec2 dx=vec2(stepPx.x*5.,0.),dy=vec2(0.,stepPx.y*5.);
       vec2 point=sunUv.xy;
       float vis=step(950.,depthAt(point))+step(950.,depthAt(point+dx))+step(950.,depthAt(point-dx))
           +step(950.,depthAt(point+dy))+step(950.,depthAt(point-dy));
       vec2 stretch=vec2(stepPx.y/stepPx.x,1.);
       float radius=length((point-uv)*stretch);
       float streak=exp(-abs(point.y-uv.y)*275.-radius*6.);
       // Radial visibility of the sun through palms, lamp posts and rooftops.
       float scatter=0.;
       if(radius<.72&&sunUv.z>0.){
         vec2 delta=(point-uv)*.0625;
         vec2 s=uv+delta*random(gl_FragCoord.xy);
         for(int j=0;j<16;j++){
           scatter+=smoothstep(430.,1100.,depthAt(s))*(1.-float(j)*.043);
           s+=delta;
         }
       }
       c+=vec3(1.,.585,.225)*vis*sunUv.z*(.021*exp(-radius*6.)+.009*streak);
       c+=vec3(1.,.56,.205)*sunUv.z*scatter*.007*exp(-radius*6.)*(1.-smoothstep(.56,.72,radius));
       float flare=exp(-length((uv-(.5-.45*(point-.5)))*stretch)*36.);
       c+=vec3(.32,.58,.77)*flare*vis*.004*sunUv.z;
     }
     c*=1.-falloff*.36;
     // A smooth shoulder preserves detail in the low sun, reflective
     // glazing and illuminated signage without clipping the midtones.
     vec3 excess=max(vec3(0.),c-.48);
     c=min(c,vec3(.48))+.52*(1.-exp(-excess/.52));
     gl_FragColor=vec4(c,1.);
     #include <colorspace_fragment>
     gl_FragColor.rgb+=(random(gl_FragCoord.xy+floor(clock*24.))-.5)*.011;
   }`,
  );
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), grade);
  quad.frustumCulled = false;
  const precipitation = rain(scene);
  let quality = 1,
    frameNum = 0,
    valid = false,
    lastY = 0;
  function resize(q: number) {
    quality = q;
    const { width: w, height: h } = renderer.domElement;
    const target = q === 2 ? 4 : q ? 2 : 0;
    if (target && maxSamples === undefined) {
      const samples = gl.getInternalformatParameter(
        gl.RENDERBUFFER,
        gl.RGBA16F,
        gl.SAMPLES,
      ) as Int32Array | null;
      maxSamples = Math.max(0, ...(samples ?? []));
    }
    const count = Math.min(target, maxSamples ?? 0);
    if (rtt.samples !== count) {
      rtt.dispose();
      rtt.samples = count;
    }
    rtt.setSize(w, h);
    stepPx.value.set(1 / w, 1 / h);
    bloom.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
    const s = Math.min(0.64, (q === 2 ? 1160 : 720) / w);
    reflection.setSize(Math.ceil(w * s), Math.ceil(h * s));
    valid = false;
  }
  function render(
    stage: T.Scene,
    camera: T.PerspectiveCamera,
    t: number,
    night: number,
    wet: number,
    rainAmount: number,
    speed: number,
    focus = 0,
  ) {
    const outside = scene === stage;
    precipitation.update(camera, t, outside ? rainAmount : 0);
    surf.wet.value = wet;
    surf.time.value = t;
    surf.rain.value = rainAmount;
    if (!quality) {
      valid = false;
      surf.reflectionStrength.value = 0;
      renderer.setRenderTarget(null);
      renderer.render(stage, camera);
      return;
    }
    const uniforms = grade.uniforms;
    uniforms.gradeFx!.value = +outside;
    uniforms.focus!.value = focus;
    const sun = uniforms.sunUv!.value;
    if (outside && night < 1 && rainAmount < 1) {
      camera.updateMatrixWorld();
      sun.set(0.292, 0.103, -0.956).multiplyScalar(950).add(camera.position).project(camera);
      const border = Math.max(Math.abs(sun.x), Math.abs(sun.y));
      sun.set(
        0.5 + 0.5 * sun.x,
        0.5 + 0.5 * sun.y,
        sun.z < 1 ? (1 - night) * (1 - rainAmount) * T.MathUtils.clamp((1 - border) / 0.16, 0, 1) : 0,
      );
    } else sun.z = 0;
    uniforms.speed!.value = outside ? Math.max(0, Math.min(1, (speed - 31) / 26)) : 0;
    uniforms.clock!.value = t;
    uniforms.night!.value = outside ? night : 0.28;
    uniforms.storm!.value = outside ? rainAmount : 0;
    const reflect = outside && wet > 0.005 && camera.position.y < 10;
    surf.reflectionStrength.value = reflect ? 1 : 0;
    if (
      reflect &&
      (!valid || quality > 1 || ++frameNum % 2 === 0 || Math.abs(lastY - camera.position.y) > 0.08)
    ) {
      mirror.copy(camera);
      mirror.position.y *= -1;
      camera.getWorldDirection(axis);
      axis.y *= -1;
      mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      mirror.up.y *= -1;
      mirror.lookAt(temp.copy(mirror.position).add(axis));
      mirror.updateMatrixWorld();
      matrix.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
      const visibility = hidden.map((o) => o.visible);
      hidden.forEach((o) => (o.visible = false));
      const auto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(reflection);
      renderer.render(scene, mirror);
      renderer.shadowMap.autoUpdate = auto;
      hidden.forEach((o, i) => (o.visible = visibility[i]!));
      valid = true;
      lastY = camera.position.y;
    } else if (!reflect) valid = false;
    renderer.setRenderTarget(rtt);
    renderer.render(stage, camera);
    quad.material = threshold;
    renderer.setRenderTarget(bloom);
    renderer.render(quad, screen);
    quad.material = grade;
    renderer.setRenderTarget(null);
    renderer.render(quad, screen);
  }
  return { resize, render };
}

function rain(scene: T.Scene) {
  let seed = 172;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const positions = [],
    tails = [];
  for (let i = 0; i < 7400; i++) {
    const x = random() * 44,
      y = random() * 20,
      z = random() * 44;
    positions.push(x, y, z, x, y, z);
    tails.push(0, 0.19 + random() * 0.27);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('tail', new T.Float32BufferAttribute(tails, 1));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock: { value: 0 }, amount: { value: 0 } },
    vertexShader: `attribute float tail;uniform float clock; varying float a;
      void main(){
        vec3 p=position;

        vec3 q=mod(vec3(p.x+clock*1.8,p.y-clock*18.,p.z+clock*2.2)-cameraPosition,vec3(44.,20.,44.))-vec3(22.,10.,22.);
        vec3 world=q+cameraPosition+vec3(-.1,1.,-.122)*tail;
        a=smoothstep(.03,1.,world.y)*(1.-smoothstep(5.5,10.,abs(q.y)))*(1.-smoothstep(12.,21.,length(q.xz)));
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:
      'uniform float amount;varying float a;void main(){gl_FragColor=vec4(.67,.81,1.,a*amount*.25);}',
  });
  const m = new T.LineSegments(geo, material);
  m.frustumCulled = false;
  scene.add(m);
  return {
    update(cam: T.PerspectiveCamera, t: number, amount: number) {
      m.visible = amount > 0.02;
      material.uniforms.clock!.value = t;
      material.uniforms.amount!.value = amount;
    },
  };
}
