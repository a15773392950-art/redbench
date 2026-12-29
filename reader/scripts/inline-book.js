(function() {
  'use strict';
  var engineUrl = new URL('../vendor/paper-flipbook/renderer.js?v=5', document.currentScript.src).href;
  var arrow = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  window.PortfolioBook = {
    mount: function(root, options) {
      var disposed = false, loaded = false, loading = false, busy = false;
      var pages = [], leaves = [], renderer = null, turn = null, pointer = null;
      var imageCache = new Map();
      var imageLimit = options.imageLimit || 12;
      var direction = 1, nearby = false;
      var saveData = navigator.connection && navigator.connection.saveData;
      var renderMotion = false, foldMotion = false, backgroundPaused = false;
      var foldouts = [], foldStates = [];
      var cur = 0, spread = true, pw = 0, ratio = 1.45, warmToken = 0, actionToken = 0;
      var resizeFrame = 0, dragFrame = 0, surfaceFrame = 0, surfaceUntil = 0, hoverTimer = 0, lastWheel = 0, wheelDistance = 0;
      var aborter = new AbortController();
      var events = new AbortController();
      var reduced = matchMedia('(prefers-reduced-motion:reduce)');
      var sound = PortfolioPaperSound.create({getContext:options.getAudioContext,allowed:function() {
        var overlay = root.closest('#work-overlay');
        return !disposed && !document.hidden && root.isConnected && (!overlay || overlay.classList.contains('open')) &&
          !document.body.classList.contains('work-closing') && (!options.scroller || options.scroller.getAttribute('aria-hidden') !== 'true');
      }});
      root.className = 'inline-book';
      root.setAttribute('aria-label', options.title + '在线画册');
      root.innerHTML = '<div class="inline-book-stage"><div class="inline-book-paper" tabindex="0" role="group" aria-label="画册，使用左右方向键翻页"><div class="inline-book-faces"></div></div><div class="inline-book-status" role="status">画册加载中…</div></div>' +
        '<div class="inline-book-controls"><button type="button" class="inline-book-prev" aria-label="上一页">'+arrow+'</button><label class="inline-book-pagination"><input type="number" class="inline-book-page" min="1" value="1" aria-label="跳转到画册页码"><span class="inline-book-total"></span></label><button type="button" class="inline-book-next" aria-label="下一页">'+arrow+'</button></div>';
      var stage = root.querySelector('.inline-book-stage'), book = root.querySelector('.inline-book-paper');
      var faces = root.querySelector('.inline-book-faces'), status = root.querySelector('.inline-book-status');
      var previous = root.querySelector('.inline-book-prev'), next = root.querySelector('.inline-book-next');
      var pageInput = root.querySelector('.inline-book-page'), total = root.querySelector('.inline-book-total');
      var controls = root.querySelector('.inline-book-controls');
      previous.disabled = next.disabled = pageInput.disabled = true;

      function on(node, type, handler, extra) { node.addEventListener(type, handler, Object.assign({signal:events.signal}, extra)); }
      function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
      function currentPage() { return spread ? (cur === 0 ? 0 : Math.min(pages.length-1,cur*2-1)) : cur; }
      function maxCur() { return spread ? Math.floor(pages.length/2) : leaves.length-1; }
      function leaf(front, back) {
        var element = document.createElement('div');
        element._front = front; element._back = back;
        return element;
      }
      function updateMotion() {
        var active = busy || renderMotion || foldMotion;
        if (active === backgroundPaused) return;
        backgroundPaused = active;
        root.dispatchEvent(new CustomEvent('portfolio-book-motion',{bubbles:true,detail:{active:active}}));
      }
      function updateControls() {
        var number = currentPage()+1;
        root.dataset.page = String(number);
        root.dataset.mode = spread ? 'spread' : 'single';
        if (document.activeElement !== pageInput) pageInput.value = number;
        pageInput.max = pages.length;
        previous.disabled = !loaded || busy || cur <= 0;
        next.disabled = !loaded || busy || cur >= maxCur();
        pageInput.disabled = !loaded || busy;
        var last = spread && cur > 0 && cur < leaves.length ? number+1 : number;
        total.textContent = (last > number ? '–'+last : '') + ' / '+pages.length;
        book.setAttribute('aria-label', options.title+'，第'+number+(last > number ? '至'+last : '')+'页，共'+pages.length+'页，使用左右方向键翻页');
        root.setAttribute('aria-busy', String(busy));
        updateMotion();
      }
      function pageImage(page, background) {
        // Identical blank pages may share a URL. Each face needs its own DOM node.
        var existing = imageCache.get(page);
        // Keep failed speculative requests quiet until the reader asks for that page.
        if (existing && (background || !existing.failed)) {
          if (!background && !existing.decoded) existing.image.fetchPriority = 'high';
          return existing;
        }
        var img = document.createElement('img');
        img.alt = options.title+'，第'+page.number+'页'; img.draggable = false; img.decoding = 'async';
        var source = window.PortfolioLocal ? PortfolioLocal.image(page.src) : Promise.resolve(page.src);
        img.fetchPriority = background ? 'low' : 'high';
        var entry = {image:img,page:page,decoded:false};
        entry.ready = source.then(function(url) { img.src = url; return img.decode(); }).then(function() { entry.decoded = true; return img; },function(error) {
          entry.failed = true;
          throw error;
        });
        entry.ready.catch(function() {});
        img._bookReady = entry.ready;
        imageCache.set(page,entry);
        return entry;
      }
      function face(page, side, background) {
        var img = pageImage(page,background).image;
        var width=pw*(page.displayWidth || 1),height=pw*ratio*(page.displayHeight || 1);
        img.className = 'inline-book-face '+side+(page.fold?' is-foldout':'');
        img.dataset.kind=page.kind || 'normal';
        Object.assign(img.style,{width:width+'px',height:height+'px',left:(side==='left'?pw-width:spread?pw:0)+'px',right:'auto'});
        return img;
      }
      function trimImages() {
        if (busy || imageCache.size <= imageLimit) return;
        // Center the cache half a spread ahead in the current reading direction.
        var current = currentPage()+1 + (spread ? .5 + direction : .5 * direction);
        var candidates = Array.from(imageCache.values()).filter(function(entry) { return (entry.decoded || entry.failed) && !entry.image.isConnected; });
        candidates.sort(function(a,b) { return Math.abs(b.page.number-current)-Math.abs(a.page.number-current); });
        candidates.forEach(function(entry) { if (imageCache.size > imageLimit) imageCache.delete(entry.page); });
      }
      function spreadFaces(at, background) {
        function stack(start,step,side) {
          var result=[];
          for(var i=start;i>=0&&i<leaves.length&&result.length<12;i+=step){
            var page=side==='left'?leaves[i]._back:leaves[i]._front;
            result.push(face(page,side,background));
            if((page.displayWidth||1)>=.999&&(page.displayHeight||1)>=.999)break;
          }
          return result.reverse();
        }
        return (spread?stack(at-1,-1,'left'):[]).concat(stack(at,1,'right'));
      }
      async function prepareFaces(at, background) {
        var layoutLeaves = leaves, images = spreadFaces(at,background);
        await Promise.all(images.map(function(img) { return img._bookReady; }));
        // WebGL may have finished starting up while the pair downloaded.
        if (!disposed && renderer && renderer.ok && layoutLeaves === leaves) await renderer.prefetch(at,background);
        return images;
      }
      function paint(prepared) {
        if (disposed || !loaded) return;
        clearFoldouts();
        var images = prepared || spreadFaces(cur);
        faces.replaceChildren.apply(faces,images);
        book.style.transform = spread ? 'translateX('+(cur === 0 ? -pw/2 : cur === leaves.length ? pw/2 : 0)+'px)' : '';
        updateControls();
        installFoldouts();
      }
      function visiblePages() {
        var result=[];
        if(spread){if(cur>0)result.push({page:leaves[cur-1]._back,side:'left'});if(cur<leaves.length)result.push({page:leaves[cur]._front,side:'right'});}
        else result.push({page:pages[cur],side:'right'});
        return result;
      }
      function updateFoldPresentation() {
        if(disposed)return;
        var fullWidth=spread?pw*2:pw,fullHeight=pw*ratio,minX=Infinity,maxX=-Infinity,minY=0,maxY=0;
        visiblePages().forEach(function(item){var w=pw*(item.page.displayWidth||1),h=fullHeight*(item.page.displayHeight||1),x=item.side==='left'?pw-w:spread?pw:0;minX=Math.min(minX,x);maxX=Math.max(maxX,x+w);maxY=Math.max(maxY,h);});
        var open=false;
        foldStates.forEach(function(state){if(state.progress<.0001||!state.bounds)return;open=true;minX=Math.min(minX,state.x+state.bounds.x0);maxX=Math.max(maxX,state.x+state.bounds.x1);minY=Math.min(minY,state.bounds.y0);maxY=Math.max(maxY,state.bounds.y1);});
        var scale=Math.min(1,(stage.clientWidth-24)/Math.max(1,maxX-minX),(innerHeight*.72)/Math.max(1,maxY-minY));
        if(!open)scale=1;
        var tx=(fullWidth/2-(minX+maxX)/2)*scale,ty=(fullHeight/2-(minY+maxY)/2)*scale;
        book.classList.toggle('fold-open',open);book.classList.toggle('fold-manipulating',open||foldMotion);
        book.style.setProperty('--fold-scale',scale);
        book.style.setProperty('--fold-handle-scale',1/scale);
        book.style.transform='translate('+tx+'px,'+ty+'px) scale('+scale+')';
        if(renderer){renderer.position();renderer.suspend(open,'foldout');}
      }
      function clearFoldouts() {
        foldouts.forEach(function(fold){fold.destroy();});foldouts=[];foldStates=[];
        foldMotion=false;book.classList.remove('fold-open','fold-manipulating');book.style.removeProperty('--fold-scale');book.style.removeProperty('--fold-handle-scale');
        if(renderer)renderer.suspend(false,'foldout');
        updateMotion();
      }
      function installFoldouts() {
        visiblePages().forEach(function(item){
          if(!item.page.fold)return;
          var x=item.side==='left'?pw-pw*item.page.displayWidth:spread?pw:0;
          var state={x:x,progress:0,bounds:null};foldStates.push(state);
          foldouts.push(PortfolioFoldout.mount({book:book,stage:stage,scroller:options.scroller,page:item.page,side:item.side,x:x,pw:pw,ratio:ratio,title:options.title,reduced:reduced.matches,
            onActivity:function(active){foldMotion=active;if(active&&renderer)renderer.endHover(true);book.classList.toggle('fold-manipulating',active||foldStates.some(function(s){return s.progress>0;}));updateMotion();},
            onProgress:function(value,bounds){state.progress=value;state.bounds=bounds;updateFoldPresentation();}}));
        });
      }
      function closeFoldouts(){return Promise.all(foldouts.map(function(fold){return fold.close();}));}
      function syncSurface(){
        foldouts.forEach(function(fold){fold.position();});
        if(options.scroller&&options.scroller.getAttribute('aria-hidden')==='true')sound.stop();
        if(!renderer)return;
        renderer.position();
        renderer.suspend(!!(options.scroller&&options.scroller.getAttribute('aria-hidden')==='true'),'pane');
      }
      function trackSurfaceTransition(e){
        if((e.target!==book&&e.target!==options.scroller)||!['transform','translate'].includes(e.propertyName))return;
        surfaceUntil=performance.now()+(e.type==='transitionrun'?800:50);
        if(surfaceFrame)return;
        function step(now){surfaceFrame=0;if(disposed)return;syncSurface();if(now<surfaceUntil)surfaceFrame=requestAnimationFrame(step);}
        surfaceFrame=requestAnimationFrame(step);
      }
      function canWarm(at) {
        return nearby && !document.hidden && !disposed && at >= 0 && at <= maxCur();
      }
      // Fetch the next pair while this page moves. GPU uploads wait for rest.
      function lookAhead(at) {
        if (saveData || !canWarm(at)) return;
        prepareFaces(at,true).catch(function() {}).finally(trimImages);
      }
      async function warm() {
        var token = ++warmToken;
        try {
          await prepareFaces(cur);
        } catch (error) {
          if (!disposed && !busy && token === warmToken) showError();
          return;
        }
        if (disposed || token !== warmToken || busy) return;
        if (renderer) {
          renderer.idle();
          root.dataset.renderer = renderer.ok ? 'webgl' : 'images';
        }
        trimImages();
        if (saveData) return;
        // One spread at a time, in reading order. A speculative failure
        // must never cover the visible page with a retry prompt.
        for (var offset of [direction,-direction,2*direction]) {
          if (token !== warmToken || disposed || busy) return;
          var at = cur + offset;
          if (!canWarm(at)) continue;
          try { await prepareFaces(at,true); } catch (error) { break; }
          trimImages();
        }
      }
      function layout() {
        if (!loaded || disposed) return;
        if (busy) { pendingLayout = true; return; }
        var page = currentPage();
        var width = stage.clientWidth;
        if (!width) return;
        var oldSpread = spread, oldWidth = pw;
        spread = width >= 640;
        var available = width - (spread ? 80 : 32);
        var scrollerStyle = options.scroller && getComputedStyle(options.scroller);
        var topInset = scrollerStyle ? parseFloat(scrollerStyle.paddingTop) || 0 : 24;
        var bottomInset = (scrollerStyle ? parseFloat(scrollerStyle.paddingBottom) || 0 : 0) + (parseFloat(getComputedStyle(root).marginBottom) || 0);
        var pageHeight = Math.max(160,Math.min(innerHeight*.76,820,innerHeight-topInset-bottomInset-controls.offsetHeight-24));
        pw = options.fitWidth ? width/(spread ? 2 : 1) : Math.floor(Math.min(available/(spread ? 2 : 1), pageHeight/ratio));
        pw = Math.max(100,pw);
        if (oldWidth === pw && oldSpread === spread && leaves.length) return;
        warmToken++;
        if (renderer) renderer.endHover(true);
        // A viewport change updates dimensions and centering as one layout.
        book.style.transition = 'none';
        leaves = [];
        if (spread) {
          for (var i=0;i<pages.length;i+=2) leaves.push(leaf(pages[i],pages[i+1] || {number:pages.length+1,src:''}));
          cur = page === 0 ? 0 : Math.min(leaves.length,Math.floor((page+1)/2));
        } else {
          pages.forEach(function(page) { leaves.push(leaf(page,page)); });
          cur = clamp(page,0,pages.length-1);
        }
        book.style.width = (spread ? pw*2 : pw)+'px';
        book.style.height = pw*ratio+'px';
        stage.style.height = Math.ceil(pw*ratio+24)+'px';
        book.style.setProperty('--page-width',pw+'px');
        if (renderer) renderer.resize();
        paint();
        void book.offsetWidth;
        book.style.transition = '';
        warm();
      }
      var pendingLayout = false;
      function finishAction() {
        sound.end();
        busy = false; turn = null; updateControls();
        trimImages();
        if (pendingLayout) { pendingLayout = false; layout(); }
        warm();
      }
      function showError(retryAction) {
        status.hidden = false; status.textContent = '书页暂时未能加载';
        var retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '重试';
        retry.onclick = function() {
          if (disposed || busy) return;
          status.hidden = true;
          if (retryAction) retryAction();
          else if (loaded) { paint(); warm(); }
          else load();
        };
        status.appendChild(retry);
      }
      async function change(dir, grab) {
        if (!loaded || busy || disposed || cur+dir < 0 || cur+dir > maxCur()) return;
        sound.unlock();
        busy = true; updateControls(); var token = ++actionToken;
        var index = dir > 0 ? cur : cur-1;
        try {
          if (renderer) renderer.endHover(true);
          await closeFoldouts();
          if(disposed || token!==actionToken)return;
          var prepared = await prepareFaces(cur+dir);
          if (disposed || token !== actionToken) return;
          if (renderer && renderer.ok && !reduced.matches) {
            turn = renderer.begin(leaves[index],index,dir,grab == null ? .3 : grab);
          }
          sound.begin(turn ? turn.p : 0);
          if (!turn) sound.play();
          if (turn) {
            lookAhead(cur+2*dir);
            book.style.transform = spread ? 'translateX('+(cur+dir === 0 ? -pw/2 : cur+dir === leaves.length ? pw/2 : 0)+'px)' : '';
            await renderer.playClick(turn);
            if (disposed || token !== actionToken) return;
          }
          direction = dir; cur += dir; paint(prepared);
          if (turn) renderer.end(turn);
          else if (renderer) renderer.idle();
          status.hidden = true;
        } catch(error) { if (!disposed) { console.warn('Book page unavailable',error); showError(function() { change(dir,grab); }); } }
        finally { if (!disposed && token === actionToken) finishAction(); }
      }
      async function jump(number) {
        if (!loaded || busy || disposed || !Number.isFinite(number)) return;
        if (renderer) renderer.endHover(true);
        number = clamp(Math.round(number),1,pages.length);
        var target = spread ? (number === 1 ? 0 : Math.floor(number/2)) : number-1;
        if (target === cur) { pageInput.value = currentPage()+1; return; }
        sound.unlock();
        busy = true; updateControls();
        var token = ++actionToken;
        try {
          await closeFoldouts();
          if(disposed || token!==actionToken)return;
          var prepared = await prepareFaces(target);
          if (disposed || token !== actionToken) return;
          sound.play();
          direction = target > cur ? 1 : -1;
          cur = target; paint(prepared); pageInput.value = currentPage()+1;
          status.hidden = true;
          if (renderer) renderer.idle();
        } catch(error) { if (!disposed) showError(function() { jump(number); }); }
        finally { if (!disposed && token === actionToken) finishAction(); }
      }
      on(previous,'click',function() { change(-1); });
      on(next,'click',function() { change(1); });
      on(pageInput,'change',function() { if (pageInput.value !== '') jump(Number(pageInput.value)); });
      on(pageInput,'keydown',function(e) {
        e.stopPropagation();
        if (e.key === 'Enter') { jump(Number(pageInput.value)); pageInput.blur(); book.focus({preventScroll:true}); }
      });
      on(book,'keydown',function(e) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); change(e.key === 'ArrowRight' ? 1 : -1); }
        if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); e.stopPropagation(); jump(e.key === 'Home' ? 1 : pages.length); }
      });
      function updateDrag() {
        dragFrame = 0;
        if (!pointer || !pointer.drag || !turn || disposed) return;
        var dx = pointer.x-pointer.startX;
        var progress = clamp(-dx*pointer.dir/pw,0,1);
        renderer.pose(turn,pointer.dir > 0 ? progress*180 : 180-progress*180);
        if (Math.abs(turn.p-progress) > .002) dragFrame = requestAnimationFrame(updateDrag);
      }
      on(book,'pointerdown',function(e) {
        if (!loaded || busy || foldStates.some(function(s){return s.progress>0;}) || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
        sound.unlock();
        if (renderer) renderer.endHover(true);
        var box = book.getBoundingClientRect();
        var dir = (e.clientX-box.left) < box.width/2 ? -1 : 1;
        if (!spread) dir = (e.clientX-box.left) < box.width*.35 ? -1 : 1;
        pointer = {id:e.pointerId,startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,dir:dir,grab:clamp((e.clientY-box.top)/box.height,0,1),drag:false,vertical:false};
        if (e.pointerType === 'mouse') e.preventDefault();
      });
      on(book,'pointermove',function(e) {
        if (!pointer || e.pointerId !== pointer.id) {
          if (!busy && !foldStates.some(function(s){return s.progress>0;}) && loaded && renderer && renderer.ok && !reduced.matches && e.pointerType === 'mouse') {
            var box = book.getBoundingClientRect(), x = e.clientX-box.left, y = (e.clientY-box.top)/box.height;
            var right = x > box.width/2, dir = right ? 1 : -1, index = right ? cur : cur-1;
            var edge = right ? box.width-x : x;
            if (index >= 0 && index < leaves.length && cur+dir >= 0 && cur+dir <= maxCur() && edge < 55 && (y < .22 || y > .78)) renderer.hover(leaves[index],index,dir,1-edge/55,y);
            else renderer.endHover(false);
          }
          return;
        }
        pointer.x = e.clientX; pointer.y = e.clientY;
        var dx = pointer.x-pointer.startX, dy = pointer.y-pointer.startY;
        if (!pointer.drag && !pointer.vertical && Math.max(Math.abs(dx),Math.abs(dy)) > 9) {
          if (Math.abs(dy) >= Math.abs(dx)) { pointer.vertical = true; return; }
          pointer.dir = dx < 0 ? 1 : -1;
          if (cur+pointer.dir < 0 || cur+pointer.dir > maxCur()) { pointer.vertical = true; return; }
          pointer.drag = true; busy = true; updateControls();
          pointer.prepared = prepareFaces(cur+pointer.dir).catch(function() { return null; });
          if (renderer && renderer.ok && !reduced.matches) {
            var idx = pointer.dir > 0 ? cur : cur-1;
            turn = renderer.begin(leaves[idx],idx,pointer.dir,pointer.grab);
          }
          sound.begin(turn ? turn.p : 0);
          book.setPointerCapture(e.pointerId);
        }
        if (pointer.drag) { e.preventDefault(); if (!turn) sound.move(clamp(-dx*pointer.dir/pw,0,1)); if (turn && !dragFrame) dragFrame = requestAnimationFrame(updateDrag); }
      });
      async function releasePointer(e, cancelled) {
        if (!pointer || pointer.id !== e.pointerId) return;
        var gesture = pointer; pointer = null; cancelAnimationFrame(dragFrame); dragFrame = 0;
        if (book.hasPointerCapture(e.pointerId)) book.releasePointerCapture(e.pointerId);
        if (gesture.drag) {
          var dx = gesture.x-gesture.startX;
          var commit = !cancelled && (-dx*gesture.dir > pw*.2 || (turn && turn.v > .7));
          var activeTurn = turn;
          var prepared = commit ? await gesture.prepared : null;
          if (disposed) return;
          if (commit && !prepared) {
            commit = false;
            showError(function() { change(gesture.dir,gesture.grab); });
          }
          if (commit && !activeTurn && renderer && renderer.ok && !reduced.matches) {
            var idx = gesture.dir > 0 ? cur : cur-1;
            activeTurn = renderer.begin(leaves[idx],idx,gesture.dir,gesture.grab);
          }
          if (commit && activeTurn) lookAhead(cur+2*gesture.dir);
          if (activeTurn) {
            await renderer.playRelease(activeTurn,gesture.dir > 0 ? (commit ? 180 : 0) : (commit ? 0 : 180));
            if (disposed) return;
          }
          if (commit) { direction = gesture.dir; cur += gesture.dir; status.hidden = true; }
          paint(commit ? prepared : undefined);
          if (activeTurn) renderer.end(activeTurn);
          else if (renderer) renderer.idle();
          finishAction();
        } else if (!cancelled && !gesture.vertical && Math.hypot(gesture.x-gesture.startX,gesture.y-gesture.startY) < 9) change(gesture.dir,gesture.grab);
      }
      on(book,'pointerup',function(e) { releasePointer(e,false); });
      on(book,'pointercancel',function(e) { releasePointer(e,true); });
      on(book,'pointerleave',function() { if (renderer && !pointer) renderer.endHover(false); });
      on(book,'dragstart',function(e) { e.preventDefault(); });
      // Leave vertical wheel/touch input entirely to the surrounding article.
      on(stage,'wheel',function(e) {
        if (e.ctrlKey || Math.abs(e.deltaX) < Math.abs(e.deltaY)*1.5 || Math.abs(e.deltaX) < 2) return;
        e.preventDefault(); e.stopPropagation();
        var now = performance.now();
        if (now-lastWheel > 220 || Math.sign(wheelDistance) !== Math.sign(e.deltaX)) wheelDistance = 0;
        lastWheel = now; wheelDistance += e.deltaX;
        clearTimeout(hoverTimer); hoverTimer = setTimeout(function() { wheelDistance = 0; },240);
        if (!busy && Math.abs(wheelDistance) > 90) { change(wheelDistance > 0 ? 1 : -1); wheelDistance = 0; }
      },{passive:false});
      var resize = new ResizeObserver(function() { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(layout); });
      resize.observe(stage);
      on(window,'resize',function() { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(layout); });
      if(options.scroller)on(options.scroller,'scroll',syncSurface,{passive:true});
      [book,options.scroller].filter(Boolean).forEach(function(node){['transitionrun','transitionend','transitioncancel'].forEach(function(type){on(node,type,trackSurfaceTransition);});});
      var paneObserver=new MutationObserver(syncSurface);
      if(options.scroller)paneObserver.observe(options.scroller,{attributes:true,attributeFilter:['aria-hidden','style']});
      var articleResize=new ResizeObserver(syncSurface);
      if(root.parentElement)articleResize.observe(root.parentElement);
      on(document,'visibilitychange',function() {
        if (document.hidden) sound.stop();
        else if (nearby && loaded && !busy) warm();
        if (renderer) renderer.suspend(document.hidden,'hidden');
      });
      async function load() {
        if (loaded || loading || disposed) return;
        loading = true;
        status.hidden = false; status.textContent = '画册加载中…';
        try {
          var manifest = new URL(options.manifest, document.baseURI);
          var data = options.initialManifest;
          options.initialManifest = null;
          if (window.PortfolioLocal) {
            data = await PortfolioLocal.read(manifest);
          } else if (!data) {
            var response = await fetch(manifest,{signal:aborter.signal});
            if (!response.ok) throw new Error('Book manifest unavailable');
            data = await response.json();
          }
          if (disposed) return;
          if (!Array.isArray(data.pages) || !data.pages.length || data.pages.length !== data.pageCount || !(data.width > 0 && data.height > 0)) throw new Error('Invalid book manifest');
          ratio = data.height/data.width;
          var assetUrl=function(file){var url=new URL(file,manifest);url.searchParams.set('v',data.revision);return url.href;};
          pages = data.pages.map(function(file,i) {
            var meta=data.pageMeta&&data.pageMeta[i]||{};
            var page=Object.assign({displayWidth:1,displayHeight:1,kind:'normal'},meta,{number:i+1,src:assetUrl(meta.closed||file)});
            if(meta.fold)page.fold={axis:meta.fold.axis,panels:meta.fold.panels.map(function(panel){return Object.assign({},panel,{src:assetUrl(panel.file)});})};
            return page;
          });
          loaded = true;
          layout();
          lookAhead(1);
          pageImage(pages[0]).ready.then(function() {
            if (disposed) return;
            if (!actionToken) status.hidden = true;
            sound.preload();
          }).catch(function() {});
          if (!reduced.matches) {
            try {
              var module = window.PortfolioLocal ? await PortfolioLocal.read(engineUrl) : await import(engineUrl);
              if (disposed) return;
              renderer = module.createPaperRenderer({ratio:ratio,cacheLimit:options.cacheLimit,onTurnProgress:function(progress) { sound.move(progress); },surfaceRoot:root.closest('#work-overlay'),loadImage:function(page) { return pageImage(page,true).ready; },onActivity:function(active) { renderMotion = active; updateMotion(); }});
              if (!renderer.init(book,function() { return {cur:cur,leaves:leaves,pw:pw,spread:spread}; })) {
                renderer.destroy(); renderer = null; root.dataset.renderer = 'images'; return;
              }
              renderer.resize(); syncSurface(); warm();
              on(renderer.canvas || book,'webglcontextlost',function() { root.dataset.renderer = 'images'; });
            } catch(error) { console.warn('Using plain book pages',error); root.dataset.renderer = 'images'; }
          } else root.dataset.renderer = 'images';
        } catch(error) { if (!disposed && error.name !== 'AbortError') { console.warn('Book unavailable',error); showError(); } }
        finally { loading = false; }
      }
      var observer = new IntersectionObserver(function(entries) {
        nearby = entries[0].isIntersecting;
        if (nearby) {
          if (!loaded) load();
          else if (!busy) warm();
          if (renderer) renderer.suspend(false,'offscreen');
        }
        else { sound.stop(); if (renderer) { renderer.endHover(true); renderer.suspend(true,'offscreen'); } }
      },{root:options.scroller || null,rootMargin:options.rootMargin || '350px 0px'});
      observer.observe(root);
      return {
        destroy:function() {
          if (disposed) return;
          disposed = true; actionToken++; warmToken++;
          sound.destroy();
          clearFoldouts();busy = renderMotion = foldMotion = false; updateMotion();
          aborter.abort(); events.abort(); observer.disconnect(); resize.disconnect();paneObserver.disconnect();articleResize.disconnect();
          cancelAnimationFrame(resizeFrame); cancelAnimationFrame(dragFrame);cancelAnimationFrame(surfaceFrame);clearTimeout(hoverTimer);
          if (renderer) renderer.destroy();
          imageCache.clear();
          root.remove();
        }
      };
    }
  };
})();
