(function() {
  'use strict';
  window.PortfolioFoldout = {
    mount:function(options) {
      var page=options.page,fold=page.fold,axis=fold.axis,pw=options.pw,ph=pw*options.ratio;
      var left=options.side==='left',progress=0,raf=0,gesture=null,disposed=false,resolveAnimation=null;
      var wrapper=document.createElement('div');wrapper.className='inline-foldout';
      wrapper.dataset.page=page.number;wrapper.dataset.axis=axis;
      var baseW=page.displayWidth*pw,baseH=page.displayHeight*ph;
      Object.assign(wrapper.style,{left:options.x+'px',top:'0px',width:baseW+'px',height:baseH+'px'});
      var paper=document.createElement('div');paper.className='inline-foldout-paper';paper.hidden=true;
      wrapper.appendChild(paper);
      var panels=[],images=[],parent=paper;
      fold.panels.forEach(function(part,i) {
        var panel=document.createElement('div');panel.className='inline-foldout-panel';
        var w=part.widthRatio*pw,h=part.heightRatio*ph;
        Object.assign(panel.style,{width:w+'px',height:h+'px'});
        if(i) {
          var previous=panels[i-1];
          if(axis==='x') {panel.style.left=(left?-w:previous.width)+'px';panel.style.transformOrigin=left?'right center':'left center';}
          else {panel.style.top=previous.height+'px';panel.style.transformOrigin='center top';}
        }
        var front=document.createElement('div');front.className='inline-foldout-front';
        var image=new Image();image.alt=options.title+'，第'+page.number+'页折页，第'+(i+1)+'段';image.draggable=false;image.decoding='async';image.src=part.src;
        front.appendChild(image);images.push(image);panel.appendChild(front);
        var back=document.createElement('div');back.className='inline-foldout-back';panel.appendChild(back);
        parent.appendChild(panel);panels.push({node:panel,width:w,height:h});parent=panel;
      });
      var handle=document.createElement('button');handle.type='button';handle.className='inline-foldout-handle';
      handle.textContent='拉开';handle.setAttribute('aria-label','展开第'+page.number+'页折页');handle.setAttribute('aria-expanded','false');
      var anchor=document.createElement('span');anchor.className='inline-foldout-anchor';anchor.setAttribute('aria-hidden','true');
      wrapper.appendChild(anchor);options.book.appendChild(wrapper);
      var layer=options.book.closest('#work-overlay');
      if(layer){handle.classList.add('is-overlay');layer.appendChild(handle);}else wrapper.appendChild(handle);
      function position(){
        if(!layer)return;
        var rect=anchor.getBoundingClientRect();
        handle.style.left=rect.left+'px';handle.style.top=rect.top+'px';
        handle.hidden=disposed||!wrapper.isConnected||!layer.classList.contains('open')||!!(options.scroller&&options.scroller.getAttribute('aria-hidden')==='true')||rect.left<0||rect.left>innerWidth||rect.top<0||rect.top>innerHeight;
      }
      var ready=Promise.all(images.map(function(image){return image.decode();}));ready.catch(function(){});
      function activity(active){options.onActivity(active);}
      function bounds(p) {
        var angle=(1-p)*Math.PI,cursor=0,min=0,max=0;
        panels.forEach(function(panel,i){var size=axis==='x'?panel.width:panel.height;var end=cursor+size*(i%2?Math.cos(angle):1);min=Math.min(min,cursor,end);max=Math.max(max,cursor,end);cursor=end;});
        if(axis==='x'&&left){var originalMin=min;min=baseW-max;max=baseW-originalMin;}
        return axis==='x'?{x0:min,x1:max,y0:0,y1:baseH}:{x0:0,x1:baseW,y0:min,y1:max};
      }
      function paint(p) {
        progress=Math.max(0,Math.min(1,p));wrapper.dataset.progress=progress.toFixed(4);
        var angle=(1-progress)*180;
        panels.forEach(function(panel,i){if(!i)return;var a=(i%2?1:-1)*angle;panel.node.style.transform=(axis==='x'?'rotateY('+(left?a:-a):'rotateX('+a)+'deg)';});
        paper.hidden=progress<.0001;
        var extent=bounds(progress);
        var target=layer?anchor:handle;
        if(axis==='x') {target.style.left=(left?extent.x0:extent.x1)+'px';target.style.top=(baseH*.5)+'px';}
        else {target.style.left=(baseW*.5)+'px';target.style.top=extent.y1+'px';}
        handle.textContent=progress>.5?'收起':'拉开';
        handle.setAttribute('aria-expanded',String(progress>.001));handle.setAttribute('aria-label',(progress>.5?'收起':'展开')+'第'+page.number+'页折页');
        options.onProgress(progress,extent);
        position();
      }
      function stop() {cancelAnimationFrame(raf);raf=0;if(resolveAnimation){resolveAnimation();resolveAnimation=null;}}
      async function animate(target) {
        stop();activity(true);
        try {await ready;} catch(error){activity(false);handle.textContent='重试';return;}
        if(disposed)return;
        var from=progress,start=performance.now(),duration=options.reduced?0:420*Math.max(.25,Math.abs(target-from));
        return new Promise(function(resolve){resolveAnimation=resolve;function step(now){if(disposed)return;var k=duration?Math.min(1,(now-start)/duration):1;paint(from+(target-from)*(.5-.5*Math.cos(Math.PI*k)));if(k<1)raf=requestAnimationFrame(step);else{raf=0;resolveAnimation=null;activity(false);resolve();}}raf=requestAnimationFrame(step);});
      }
      var skipClick=false;
      handle.addEventListener('click',function(e){e.stopPropagation();if(skipClick){skipClick=false;return;}animate(progress>.5?0:1);});
      handle.addEventListener('keydown',function(e){
        e.stopPropagation();var delta=0;
        if(e.key==='Escape'||e.key==='Home'){e.preventDefault();animate(0);return;}
        if(e.key==='End'){e.preventDefault();animate(1);return;}
        if(e.key==='ArrowRight'||e.key==='ArrowDown')delta=.15;
        if(e.key==='ArrowLeft'||e.key==='ArrowUp')delta=-.15;
        if(delta){e.preventDefault();animate(Math.max(0,Math.min(1,progress+delta)));}
      });
      handle.addEventListener('pointerdown',function(e){
        if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
        e.stopPropagation();stop();skipClick=false;
        gesture={id:e.pointerId,x:e.clientX,y:e.clientY,start:progress,moved:false,vertical:false,scroll:options.scroller?options.scroller.scrollTop:0,direction:axis==='x'?(left?-1:1):1,ready:false};
        handle.setPointerCapture(e.pointerId);
        var current=gesture;ready.then(function(){if(gesture===current)current.ready=true;}).catch(function(){});
      });
      handle.addEventListener('pointermove',function(e){
        if(!gesture||e.pointerId!==gesture.id)return;e.stopPropagation();
        var dx=e.clientX-gesture.x,dy=e.clientY-gesture.y,main=axis==='x'?dx:dy,cross=axis==='x'?dy:dx;
        if(!gesture.moved&&Math.max(Math.abs(main),Math.abs(cross))>8){
          if(axis==='x'&&Math.abs(cross)>Math.abs(main))gesture.vertical=true;
          if(!gesture.vertical){
          gesture.moved=true;activity(true);
          if(axis==='x'&&options.stage.clientWidth<640&&gesture.start<.1)gesture.direction=Math.sign(main)||1;
          }
        }
        if(gesture.vertical&&layer&&options.scroller){e.preventDefault();options.scroller.scrollTop=gesture.scroll-dy;return;}
        if(gesture.vertical||!gesture.moved)return;
        e.preventDefault();
        var travel=Math.max(100,Math.min(axis==='x'?pw*1.1:ph*.7,(axis==='x'?options.stage.clientWidth:innerHeight)*.25));
        if(gesture.ready)paint(gesture.start+main*gesture.direction/travel);
      });
      function release(e,cancelled){
        if(!gesture||e.pointerId!==gesture.id)return;e.stopPropagation();var current=gesture;gesture=null;
        if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);
        if(current.moved){skipClick=true;animate(cancelled?current.start:progress>.5?1:0);}
        else if(current.vertical)skipClick=true;
      }
      handle.addEventListener('pointerup',function(e){release(e,false);});
      handle.addEventListener('pointercancel',function(e){release(e,true);});
      handle.addEventListener('wheel',function(e){
        if(!layer||!options.scroller||e.ctrlKey||!e.deltaY)return;
        e.preventDefault();e.stopPropagation();
        options.scroller.scrollTop+=e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?options.scroller.clientHeight:1);
      },{passive:false});
      paint(0);
      return {position:position,get progress(){return progress;},close:function(){return progress>0?animate(0):Promise.resolve();},
        destroy:function(){if(disposed)return;disposed=true;stop();activity(false);options.onProgress(0,bounds(0));handle.remove();wrapper.remove();}};
    }
  };
})();
