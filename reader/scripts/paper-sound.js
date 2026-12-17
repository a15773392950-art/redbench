(function() {
  'use strict';
  var assetRoot = new URL('../resource/audio/book/',document.currentScript.src);
  var encoded = null, decoded = new WeakMap();
  var windowCurve = new Float32Array(48);
  for (var i=0;i<windowCurve.length;i++) windowCurve[i]=Math.pow(Math.sin(Math.PI*i/(windowCurve.length-1)),2);

  function preload() {
    if (!encoded) encoded=Promise.all([1,2,3].map(function(number) {
      var url=new URL('page-turn-'+number+'.m4a?v=1',assetRoot);
      if (window.PortfolioLocal) return PortfolioLocal.bytes(url);
      return fetch(url).then(function(response) {
        if (!response.ok) throw new Error('Paper sound unavailable');
        return response.arrayBuffer();
      });
    })).catch(function(error) { encoded=null; throw error; });
    return encoded;
  }
  function decode(context) {
    if (!decoded.has(context)) decoded.set(context,preload().then(function(files) {
      return Promise.all(files.map(function(file) { return context.decodeAudioData(file.slice(0)); }));
    }).then(function(buffers) {
      return buffers.map(function(buffer) {
        var reverse=context.createBuffer(buffer.numberOfChannels,buffer.length,buffer.sampleRate);
        for (var channel=0;channel<buffer.numberOfChannels;channel++) {
          var input=buffer.getChannelData(channel),output=reverse.getChannelData(channel);
          for (var i=0;i<input.length;i++) output[i]=input[input.length-1-i];
        }
        return {forward:buffer,reverse:reverse};
      });
    }).catch(function(error) { decoded.delete(context); throw error; }));
    return decoded.get(context);
  }

  window.PortfolioPaperSound={create:function(options) {
    var context=null, buffers=null, loading=null, tone=null, output=null;
    var session=null, variant=0, sequence=0, disposed=false, voices=new Set();
    function unlock() {
      if (disposed) return null;
      try {
        if (!context) context=options.getContext?options.getContext():new (window.AudioContext||window.webkitAudioContext)();
        if (!context||context.state==='closed') return null;
        if (!output) {
          tone=context.createBiquadFilter();tone.type='lowpass';tone.frequency.value=6200;tone.Q.value=.5;
          output=context.createGain();output.gain.value=.55;
          tone.connect(output);output.connect(context.destination);
        }
        if (!loading) loading=decode(context).then(function(result) { if(!disposed)buffers=result; }).catch(function() { loading=null; });
        if (context.state!=='running') context.resume().catch(function() {});
        return context;
      } catch(error) { return null; }
    }
    function stop() {
      sequence++;session=null;
      voices.forEach(function(voice) {
        try {
          var now=context.currentTime, gain=voice.gain.gain;
          if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
          else {gain.cancelScheduledValues(0);gain.setValueAtTime(Math.min(gain.value,voice.amplitude),now);}
          gain.linearRampToValueAtTime(0,now+.025);voice.source.stop(now+.03);
        } catch(error) {}
      });
    }
    function emit(buffer,offset,duration,amplitude,rate) {
      if(disposed||!options.allowed()||context.state!=='running'||voices.size>=5)return;
      try {
        var source=context.createBufferSource(),gain=context.createGain(),now=context.currentTime+.006;
        source.buffer=buffer;source.playbackRate.value=rate;
        var curve=new Float32Array(windowCurve.length);
        for(var i=0;i<curve.length;i++)curve[i]=windowCurve[i]*amplitude;
        gain.gain.setValueAtTime(0,context.currentTime);gain.gain.setValueCurveAtTime(curve,now,duration);
        source.connect(gain);gain.connect(tone);
        var voice={source:source,gain:gain,amplitude:amplitude};voices.add(voice);
        source.onended=function() {source.disconnect();gain.disconnect();voices.delete(voice);};
        source.start(now,offset,Math.min(buffer.duration-offset,duration*rate));
      } catch(error) {}
    }
    function begin(progress) {
      stop();unlock();
      session={variant:variant++,progress:progress||0,when:performance.now(),grainTime:-Infinity};
    }
    function move(progress) {
      if(!session||disposed)return;
      var now=performance.now(),delta=progress-session.progress,dt=Math.max(.008,Math.min(.08,(now-session.when)/1000));
      session.progress=progress;session.when=now;
      if(!buffers||!context||Math.abs(delta)<.00001||!options.allowed()||context.state!=='running')return;
      if(context.currentTime-session.grainTime<.04)return;
      var speed=Math.min(5,Math.abs(delta)/dt),strength=Math.min(1,Math.sqrt(speed/2));
      var pair=buffers[session.variant%Math.min(2,buffers.length)],buffer=delta<0?pair.reverse:pair.forward;
      // Overlapping windows stretch recorded paper friction without lowering its pitch.
      var duration=.14,rate=.96+strength*.12;
      var start=buffer.duration*.07,span=Math.max(0,buffer.duration*.87-start-duration*rate);
      var position=delta<0?1-progress:progress;
      var offset=Math.max(0,Math.min(buffer.duration-duration*rate,start+Math.max(0,Math.min(1,position))*span+(Math.random()-.5)*.025));
      tone.frequency.setTargetAtTime(2800+strength*3400,context.currentTime,.025);
      emit(buffer,offset,duration,.14+strength*.42,rate);
      session.grainTime=context.currentTime;
    }
    function play() {
      stop();var ctx=unlock(),ticket=sequence,started=performance.now();
      function start() {
        if(disposed||ticket!==sequence||!buffers||!options.allowed()||ctx.state!=='running'||performance.now()-started>200)return;
        var buffer=buffers[variant++%buffers.length].forward;
        tone.frequency.setTargetAtTime(6200,ctx.currentTime,.02);
        emit(buffer,0,buffer.duration,.42,1);
      }
      if(!ctx)return;
      if(buffers&&ctx.state==='running')start();
      else Promise.all([loading,ctx.resume()]).then(start).catch(function() {});
    }
    return {preload:function() {preload().catch(function() {});},unlock:unlock,begin:begin,move:move,play:play,
      end:function() {if(session)stop();},stop:stop,destroy:function() {
        stop();disposed=true;buffers=null;
        setTimeout(function() {
          if(tone)tone.disconnect();if(output)output.disconnect();
          if(context&&!options.getContext)context.close().catch(function() {});
        },45);
      }};
  }};
})();
