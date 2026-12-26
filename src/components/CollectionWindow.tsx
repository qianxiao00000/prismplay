import React,{useLayoutEffect,useRef,useState} from 'react';

// Use measured card pitch so the grid follows the native zoom and DPI.
export function CollectionWindow({count,layout,zoom,children}:{
  count:number;layout:string;zoom:number;children:(start:number,end:number)=>React.ReactNode
}){
  const grid=useRef<HTMLDivElement>(null);
  const [range,set]=useState({start:0,end:80,top:0,bottom:0});
  useLayoutEffect(()=>{
    const el=grid.current!,root=el.closest<HTMLElement>('.prism-page')!;
    let frame=0;
    const measure=()=>{
      const first=el.querySelector('button');
      if(!first || count<=100)return;
      const style=getComputedStyle(el);
      const cols=layout==='list'?1:Math.max(1,style.gridTemplateColumns.split(' ').length);
      const pitch=first.getBoundingClientRect().height+(parseFloat(style.rowGap)||0);
      if(!pitch)return;
      const y=root.getBoundingClientRect().top-el.getBoundingClientRect().top;
      const total=Math.ceil(count/cols);
      const a=Math.max(0,Math.min(total-1,Math.floor(y/pitch)-4));
      const b=Math.min(total,Math.max(a+1,Math.ceil((y+root.clientHeight)/pitch)+4));
      set(old=>old.start===a*cols && old.end===b*cols && old.top===a*pitch && old.bottom===(total-b)*pitch?old:
        {start:a*cols,end:b*cols,top:a*pitch,bottom:(total-b)*pitch});
    };
    const queue=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure)};
    const observer=new ResizeObserver(queue);
    observer.observe(root);observer.observe(el);
    root.addEventListener('scroll',measure,{passive:true});measure();
    return ()=>{observer.disconnect();cancelAnimationFrame(frame);root.removeEventListener('scroll',measure)};
  },[layout,zoom,count]);
  const virtual=count>100 && range.start<count;
  return <div ref={grid} className="collection-items" data-layout={layout}
    style={{paddingTop:virtual?range.top:0,paddingBottom:virtual?range.bottom:0,overflowAnchor:'none',
      '--tile':zoom+'px'} as React.CSSProperties}>
    {virtual?children(range.start,range.end):children(0,count)}
  </div>
}
