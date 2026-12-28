-- Native overlays stay on the video surface, including fullscreen.
local mp = require 'mp'
local get = mp.get_property
local num = mp.get_property_number
local overlay = mp.create_osd_overlay('ass-events')
local visible = false
local function update()
    if not visible then return end
    local w,h = mp.get_osd_size()
    if h < 1 then return end
    overlay.res_x, overlay.res_y = math.floor(w * 720 / h),720
    local rate = num('video-bitrate',0)+num('audio-bitrate',0)
    local rows = {
      'PRISMPLAY    /    播放信息',
      string.format('%d × %d    %s    %.2f fps',num('width',0),num('height',0),get('video-format',''),num('container-fps',0)),
      '色彩    '..get('video-params/primaries','—')..'   '..get('video-params/gamma','—'),
      '解码    '..get('hwdec-current','软件')..'    丢帧 '..num('frame-drop-count',0),
      '音频    '..get('audio-codec-name','—'),
      string.format('码率    %.1f Mbps',rate/1000000),
      string.format('下载    %.2f MiB/s',num('cache-speed',0)/1048576),
      string.format('预读    %.1f 秒',num('demuxer-cache-duration',0)),
      'Tab 关闭    ·    i 原生统计'
    }
    overlay.data = [[{\an7\pos(32,38)\fnMicrosoft YaHei UI\fs18\bord0\shad0\1c&HFFF1DA&\3c&H1A1009&\4c&H1A1009&\xshad1\yshad1\bord3}]]..table.concat(rows,[[\N]])
    overlay:update()
end
mp.add_key_binding(nil,'diagnostics',function()
    visible=not visible
    if visible then update() else overlay:remove() end
end)
mp.add_periodic_timer(0.5,update)
local timer, original
mp.add_forced_key_binding('SPACE','temporary-speed',function(e)
    if e.event=='down' then
        timer=mp.add_timeout(0.35,function()
            original=num('speed',1)
            mp.set_property_number('speed',math.max(3,original))
            mp.osd_message('临时倍速  ×'..get('speed'),1)
        end)
    elseif e.event=='up' and timer then
        timer:kill()
        timer=nil
        if original then mp.set_property_number('speed',original);original=nil
        elseif not e.canceled then mp.commandv('cycle','pause') end
    elseif e.event=='press' then mp.commandv('cycle','pause') end
end,{complex=true})
mp.add_key_binding('MBTN_LEFT','pause-click',function() mp.commandv('cycle','pause') end)
mp.add_key_binding('MBTN_LEFT_DBL','full-click',function()
    if num('wid',-1)>0 then mp.commandv('script-message','prism-fullscreen')
    else mp.commandv('cycle','fullscreen') end
end)
mp.add_key_binding('WHEEL_UP','louder',function() mp.command('osd-auto add volume 3') end)
mp.add_key_binding('WHEEL_DOWN','quieter',function() mp.command('osd-auto add volume -3') end)

-- Add at most one filter after the input video format is known.
local opts = {processing='off', rifemode='auto'}
require('mp.options').read_options(opts,'prism')
local light = opts.rifemode=='light'
local enhanced, monitor, pending = false, nil, nil
local function reset_filter(reason)
    if pending then pending:kill(); pending=nil end
    if monitor then monitor:kill(); monitor=nil end
    if not enhanced then return end
    enhanced=false
    mp.commandv('vf','remove','@prismfx')
    mp.osd_message(reason or '增强不可用或丢帧过多，已恢复原画',3)
end
local function start_filter()
    if opts.processing=='off' or enhanced or pending then return end
    pending=mp.add_timeout(0.8,function()
        pending=nil
        local width,height=num('width',0),num('height',0)
        local gamma=get('video-params/gamma','')
        local sdr=gamma=='bt.1886' or gamma=='srgb' or gamma=='bt.709' or gamma=='gamma2.2'
        local fps=num('container-fps',0)
        local filter
        if width<1 or height<1 then return end
        if opts.processing=='rife' and sdr and width<=1920 and height<=1080 and fps>0 and fps<=30 then
            if not os.getenv('PRISM_AI') then mp.osd_message('RIFE 组件未就绪',2);return end
            local script=os.getenv('PRISM_AI'):gsub('\\','/')..'/prism.vpy'
            local queue=light and ':buffered-frames=2:concurrent-frames=1' or ':buffered-frames=4:concurrent-frames=2'
            filter='vapoursynth=file=%'..#script..'%'..script..queue
        elseif opts.processing=='motion' and sdr and width<=1280 and height<=720 and fps>0 and fps<=30 then
            filter='lavfi=[format=yuv420p,minterpolate=fps=48:mi_mode=mci:me=ds:search_param=8]'
        elseif get('hwdec-current')=='d3d11va' and sdr then
            if opts.processing=='super' and width<=1920 and height<=1080 then
                filter='d3d11vpp=scale=2:scaling-mode=nvidia'
            elseif opts.processing=='hdr' and get('target-trc')~='bt.1886' then
                filter='d3d11vpp=nvidia-true-hdr=yes'
            end
        end
        if not filter then mp.osd_message('当前片源或解码模式不适用，保留原画',2);return end
        enhanced=true
        local resume=opts.processing=='rife' and not mp.get_property_bool('pause')
        if resume then mp.set_property_bool('pause',true) end
        if not mp.commandv('vf','add','@prismfx:'..filter) then
            if resume then mp.set_property_bool('pause',false) end
            reset_filter();return
        end
        if resume then
            mp.osd_message('正在启动 RIFE 插帧…',4)
            mp.add_timeout(0.18,function() mp.set_property_bool('pause',false) end)
        end
        local last=num('frame-drop-count',0)
        local warmup, slow = 2, 0
        monitor=mp.add_periodic_timer(1,function()
            local now=num('frame-drop-count',0)
            local dropped=now-last
            last=now
            if mp.get_property_bool('pause') or mp.get_property_bool('seeking') or mp.get_property_bool('paused-for-cache') then
                slow=0
                warmup=1
                return
            end
            if warmup>0 then warmup=warmup-1;return end
            if dropped>=5 or math.abs(num('avsync',0))>0.35 then slow=slow+1 else slow=0 end
            if slow>=2 then
                if opts.processing=='rife' and opts.rifemode=='auto' and not light then
                    light=true
                    reset_filter('持续掉帧或音画不同步，切换到低占用插帧')
                    start_filter()
                else
                    reset_filter('持续掉帧或音画不同步，已关闭画面增强')
                end
            end
        end)
    end)
end
local function stop_filter()
    reset_filter('已关闭画面增强')
end
local function toggle_filter()
    if enhanced or pending then stop_filter() else start_filter() end
end
mp.register_event('file-loaded',start_filter)
mp.register_script_message('prism-toggle-fx',toggle_filter)
mp.register_script_message('prism-stop-fx',stop_filter)
mp.add_key_binding('Ctrl+g','toggle-enhancement',toggle_filter)
