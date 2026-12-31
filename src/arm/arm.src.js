import {WebGLRenderer,Scene,PerspectiveCamera,DirectionalLight,EquirectangularReflectionMapping,Group,Vector3,Quaternion,Raycaster,Vector2,Plane,PCFShadowMap,SRGBColorSpace,ACESFilmicToneMapping} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {HDRLoader} from 'three/examples/jsm/loaders/HDRLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// Joint limits and rest pose come from the MuJoCo Menagerie model.
const LIMITS=[[-2.9,2.9],[-1.76,1.76],[-2.9,2.9],[-3.07,-.07],[-2.9,2.9],[-.01,3.75],[-2.9,2.9]];
const REST=[0,-.35,0,-2.1,0,2.1,.785];
const TURN=2.8; // studio rotation, radians
const TIP=.1034; // hand frame to fingertips, metres

export async function start(stage,url,studio){
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  const renderer=new WebGLRenderer({antialias:true,alpha:true});
  renderer.outputColorSpace=SRGBColorSpace;renderer.toneMapping=ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=PCFShadowMap;
  const scene=new Scene(),camera=new PerspectiveCamera(26,1,.1,20);
  const lamp=(x,y,z,i)=>{const l=new DirectionalLight(0xffffff,i);l.position.set(x,y,z);scene.add(l);return l;};
  const sun=lamp(1.6,3,2.2,2.1);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.radius=3;sun.shadow.bias=-.0004;sun.shadow.normalBias=.03;
  Object.assign(sun.shadow.camera,{left:-1.3,right:1.3,top:1.3,bottom:-1.3,near:.5,far:7});
  lamp(-3,1.6,-2.4,1.2);

  // A photographed studio lights the arm, so its softboxes show up as highlights on the plastic.
  const [{scene:arm},light]=await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url),new HDRLoader().loadAsync(studio)]);
  light.mapping=EquirectangularReflectionMapping;scene.environment=light;scene.environmentIntensity=.95;scene.environmentRotation.y=TURN;
  const root=new Group();root.rotation.x=-Math.PI/2;root.add(arm);scene.add(root);
  arm.traverse(o=>{if(!o.isMesh)return;o.castShadow=o.receiveShadow=true;o.material.roughness=o.material.name==='black'?.32:.26;});
  const links=[1,2,3,4,5,6,7].map(i=>arm.getObjectByName('link'+i));
  const base=links.map(l=>l.quaternion.clone());
  const hand=arm.getObjectByName('hand'),fingers=['left_finger','right_finger'].map(n=>arm.getObjectByName(n));
  const fingerHome=fingers.map(f=>f.position.clone());

  const Z=new Vector3(0,0,1),q=[...REST],rest=[...REST],turn=new Quaternion();
  const pose=()=>{links.forEach((l,i)=>l.quaternion.copy(base[i]).multiply(turn.setFromAxisAngle(Z,q[i])));root.updateMatrixWorld(true);};
  const grip=w=>{fingers[0].position.y=fingerHome[0].y+w;fingers[1].position.y=fingerHome[1].y-w;};

  // Damped least squares: 3 rows for the fingertip position, 3 for the direction the gripper points.
  const tip=new Vector3(),dir=new Vector3(),want=new Vector3(),goal=new Vector3(),err=new Vector3(),ax=new Vector3(),at=new Vector3(),t=new Vector3(),wq=new Quaternion();
  function solve(){
    hand.getWorldQuaternion(wq);dir.copy(Z).applyQuaternion(wq);hand.getWorldPosition(tip).addScaledVector(dir,TIP);
    err.copy(goal).sub(tip).clampLength(0,.05);const turnErr=t.copy(dir).cross(want).clampLength(0,.12);
    const W=.22,e=[err.x,err.y,err.z,turnErr.x*W,turnErr.y*W,turnErr.z*W],J=[];
    links.forEach(l=>{l.getWorldQuaternion(wq);ax.copy(Z).applyQuaternion(wq);l.getWorldPosition(at);const v=at.subVectors(tip,at);const c=new Vector3().crossVectors(ax,v);J.push([c.x,c.y,c.z,ax.x*W,ax.y*W,ax.z*W]);});
    const A=Array.from({length:6},(_,r)=>Array.from({length:7},(_,c)=>c===6?e[r]:J.reduce((s,j)=>s+j[r]*j[c],0)+(r===c?.004:0)));
    for(let i=0;i<6;i++){for(let r=i+1;r<6;r++){const f=A[r][i]/A[i][i];for(let c=i;c<7;c++)A[r][c]-=f*A[i][c];}}
    const x=Array(6);for(let i=5;i>=0;i--){x[i]=A[i][6];for(let c=i+1;c<6;c++)x[i]-=A[i][c]*x[c];x[i]/=A[i][i];}
    q.forEach((v,i)=>{const d=Math.max(-.025,Math.min(.025,J[i].reduce((s,j,k)=>s+j*x[k],0)+(rest[i]-v)*.004));q[i]=Math.min(LIMITS[i][1],Math.max(LIMITS[i][0],v+d));});
    pose();
  }

  const shoulder=new Vector3(0,.42,0);
  function aim(p){ // keep the target where the arm can reach it without folding into itself
    const v=p.clone().sub(shoulder);
    // Near the base and to its left, bring the target forward, so the arm swings around the front instead of through itself.
    v.z=Math.max(v.z,Math.sqrt(Math.max(0,.1296-v.x*v.x)),v.x<0?.2:-1);const r=v.length();v.multiplyScalar(Math.min(.68,Math.max(.4,r))/r);
    p.copy(shoulder).add(v);p.y=Math.max(p.y,.12);return p;
  }
  const ray=new Raycaster(),mouse=new Vector2(),face=new Plane(),target=new Vector3(.5,.5,.12),speed=new Vector3();
  let pointer=null,last=-1e9,closed=false,width=.04;
  const onMove=e=>{pointer=[e.clientX,e.clientY];last=performance.now();};
  addEventListener('pointermove',onMove,{passive:true});
  addEventListener('pointerdown',e=>{onMove(e);closed=true;},{passive:true});
  for(const n of ['pointerup','pointercancel'])addEventListener(n,()=>{closed=false;},{passive:true});

  const canvas=renderer.domElement;stage.append(canvas);
  function size(){const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(w,h,false);
    const a=w/h;camera.aspect=a;const d=2.72*Math.max(1,.86/a);camera.position.set(0.12+d*.36,.66+d*.03,d*.93);camera.lookAt(0.12,.53,0);camera.updateProjectionMatrix();}
  size();

  const place=now=>{
    if(pointer&&now-last<4000){
      const b=canvas.getBoundingClientRect();mouse.set((pointer[0]-b.left)/b.width*2-1,1-(pointer[1]-b.top)/b.height*2);
      mouse.x=Math.max(-.7,Math.min(1.4,mouse.x)); // the left edge of the stage sits under the text
      mouse.y=Math.max(-1.2,Math.min(1.2,mouse.y));
      camera.getWorldDirection(t);face.setFromNormalAndCoplanarPoint(t.negate(),new Vector3(.35,.5,.16));
      ray.setFromCamera(mouse,camera);if(ray.ray.intersectPlane(face,at))return aim(at.clone());
    }
    const s=now/1000;return aim(new Vector3(.5+.1*Math.sin(s*.6),.52+.18*Math.sin(s*.85+1),.24*Math.sin(s*.5)));
  };
  goal.copy(target);want.set(.55,-.83,.05).normalize();pose();grip(width);for(let i=0;i<200;i++)solve();

  let frame=0,prev=0;
  function tick(now){
    frame=requestAnimationFrame(tick);const dt=Math.min(.033,(now-prev)/1000||.016);prev=now;
    const p=place(now),k=42,c=12; // spring towards the target, slightly under-damped
    speed.addScaledVector(t.copy(p).sub(target),k*dt).multiplyScalar(Math.exp(-c*dt));target.addScaledVector(speed,dt);
    aim(goal.copy(target));rest[0]=Math.atan2(-goal.z,goal.x);want.copy(goal).sub(shoulder).normalize();want.y-=.55;want.normalize();
    for(let i=0;i<4;i++)solve();
    width+=((closed?.002:.04)-width)*(1-Math.exp(-14*dt));grip(width);
    renderer.render(scene,camera);
  }
  const run=on=>{cancelAnimationFrame(frame);frame=0;if(on&&!still.matches){prev=performance.now();frame=requestAnimationFrame(tick);}};
  let seen=false;new IntersectionObserver(([e])=>{seen=e.isIntersecting;run(seen&&!document.hidden);}).observe(stage);
  document.addEventListener('visibilitychange',()=>run(seen&&!document.hidden));
  still.addEventListener('change',()=>run(seen));
  new ResizeObserver(()=>{size();renderer.render(scene,camera);}).observe(stage);
  renderer.render(scene,camera);stage.classList.add('is-live');
}
