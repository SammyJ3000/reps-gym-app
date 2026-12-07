--[[ GYM for Rockbox (iPod classic). Logs a Reps workout with the click wheel.
  Plan in:  /.rockbox/gym/plan.txt   (this week of your Reps programme, written by scripts/ipod_sync.mjs)
  Logs out: /.rockbox/gym/logs/<start time>.txt  (one line per ticked set, written as you go)
  Install:  copy this file to /.rockbox/rocks/apps/gym.lua (scripts/ipod_sync.mjs does it for you)

  Controls during a set:
    wheel         change the number that's picked (weight or reps)
    <<            pick weight; press again to change the step (2.5, 1, 0.5 kg)
    >>            pick reps (or seconds for a timed exercise)
    centre        tick the set, then rest
    hold centre   fix the last set
    play/pause    play or pause music
    menu          back to the exercise list (finish from there)
]]

require "actions"   -- loads rb.actions (button names)
-- Top-level helpers are globals on purpose: Rockbox Lua allows a function at most 30 upvalues (outer locals),
-- and run_session uses far more helpers than that (otherwise Rockbox stops with "more than 30 upvalues").

DIR      = "/.rockbox/gym"
PLAN     = DIR .. "/plan.txt"
LOGDIR   = DIR .. "/logs"
W, H     = rb.LCD_WIDTH, rb.LCD_HEIGHT
HZ       = rb.HZ

-- actions -----------------------------------------------------------------
A = {}
for k, v in pairs(rb.actions) do if string.find(k, "PLA_") then A[k] = v end end
function act(t) return rb.get_plugin_action(t or HZ / 4) end
function is(a, ...) for _, n in ipairs({...}) do if A[n] and a == A[n] then return true end end return false end

-- colour ------------------------------------------------------------------
function rgb(r, g, b) return rb.lcd_rgbpack(r, g, b) end
BG     = rgb(12, 12, 14)
INK    = rgb(245, 245, 240)   -- the one thing to read
DIM    = rgb(130, 130, 138)   -- labels, secondary
FAINT  = rgb(55, 55, 62)      -- rules, empty pips
LIVE   = rgb(255, 178, 64)    -- only for what is live: the number being set, the rest timer
DONE   = rgb(120, 220, 150)   -- ticked
GYM    = rgb(91, 155, 255)    -- Gym's own blue (its chip on Home): where you are, the header and the selected row
SEL    = rgb(32, 32, 38)      -- the selected row's fill

function fg(c) rb.lcd_set_foreground(c) end
function clear() rb.lcd_set_background(BG) rb.lcd_clear_display() end
function text(x, y, s, c, bg)   -- bg: the fill the text sits on, when it isn't the screen's own
  fg(c or INK)
  if bg then rb.lcd_set_background(bg) end
  rb.lcd_putsxy(x, y, s)
  if bg then rb.lcd_set_background(BG) end
end
function tw(s) local _, w, h = rb.font_getstringsize(s, rb.FONT_UI) return w, h end
function centre(y, s, c) local w = tw(s) text(math.floor((W - w) / 2), y, s, c) end
function rect(x, y, w, h, c) fg(c) rb.lcd_fillrect(x, y, w, h) end

-- big numbers: drawn from blocks so they read from arm's length --------------
-- segments: a top, b top-right, c bottom-right, d bottom, e bottom-left, f top-left, g middle
SEG = { ["0"]="abcdef", ["1"]="bc", ["2"]="abged", ["3"]="abgcd", ["4"]="fgbc",
  ["5"]="afgcd", ["6"]="afgedc", ["7"]="abc", ["8"]="abcdefg", ["9"]="abcdfg", ["-"]="g" }
function digit_w(s) return s * 6 end
function draw_char(ch, x, y, s, c)
  local t, w, h = s, s * 6, s * 10          -- stroke, width, height
  if ch == "." then rect(x, y + h - t, t, t, c) return t * 2 end
  if ch == ":" then rect(x, y + h / 4, t, t, c) rect(x, y + h * 3 / 4 - t, t, t, c) return t * 2 end
  local segs = SEG[ch]; if not segs then return w + t end
  local half = math.floor(h / 2)
  for i = 1, #segs do
    local g = string.sub(segs, i, i)
    if g == "a" then rect(x, y, w, t, c)
    elseif g == "d" then rect(x, y + h - t, w, t, c)
    elseif g == "g" then rect(x, y + half - math.floor(t / 2), w, t, c)
    elseif g == "f" then rect(x, y, t, half, c)
    elseif g == "e" then rect(x, y + half, t, h - half, c)
    elseif g == "b" then rect(x + w - t, y, t, half, c)
    elseif g == "c" then rect(x + w - t, y + half, t, h - half, c) end
  end
  return w + t + math.floor(t / 2)
end
function big_w(str, s)
  local n = 0
  for i = 1, #str do local ch = string.sub(str, i, i)
    if ch == "." or ch == ":" then n = n + s * 2 else n = n + digit_w(s) + s + math.floor(s / 2) end end
  return n
end
function big(str, x, y, s, c)
  for i = 1, #str do x = x + draw_char(string.sub(str, i, i), x, y, s, c) end
end

-- sound: a short beep if this build allows it, otherwise flash the screen -----
function beep(n)
  for _ = 1, (n or 1) do
    local ok = pcall(function() rb.beep_play(1500, 120, 1500) end)
    if not ok then rb.backlight_on() end
    rb.sleep(HZ / 5)
  end
end

-- formatting ----------------------------------------------------------------
-- Rockbox Lua has whole numbers only, so weights are kept in tenths of a kg (375 = 37.5 kg).
function tenths(str)
  str = tostring(str or "0")
  local whole, frac = string.match(str, "^(%d*)%.?(%d?)")
  return (tonumber(whole ~= "" and whole or "0") or 0) * 10 + (tonumber(frac ~= "" and frac or "0") or 0)
end
function kg(t) local f = t % 10 local w = string.format("%d", (t - f) / 10) if f == 0 then return w end return w .. "." .. string.format("%d", f) end
function mmss(s) s = math.max(0, math.floor(s)) return string.format("%d:%02d", math.floor(s / 60), s % 60) end

-- files -------------------------------------------------------------------
function mkdir(p) pcall(function() rb.mkdir(p) end) end
function split(line)
  local t = {}
  for f in string.gmatch(line .. "|", "([^|]*)|") do t[#t + 1] = f end
  return t
end
function load_plan()
  local lines, f = {}, io.open(PLAN, "r")
  if f then for l in f:lines() do lines[#lines + 1] = l end f:close() end
  local plan = { week = "", name = "", prog = "", rest = 90, sessions = {}, lib = {} }
  local cur
  for _, l in ipairs(lines) do
    l = string.gsub(l, "\r", "")
    local p = split(l)
    if p[1] == "WEEK" then plan.week, plan.name, plan.prog, plan.rest = p[2] or "", p[3] or "", p[4] or "", tonumber(p[5]) or 90
    elseif p[1] == "SESSION" then cur = { name = p[2] or "Session", done = p[3] == "done", ex = {} } plan.sessions[#plan.sessions + 1] = cur
    elseif p[1] == "EX" and cur then
      local reps, timed = p[4] or "8", false
      if string.sub(reps, 1, 1) == "T" then timed, reps = true, string.sub(reps, 2) end
      cur.ex[#cur.ex + 1] = { name = p[2], sets = tonumber(p[3]) or 3, reps = tonumber(reps) or 8,
        weight = tenths(p[5]), rest = tonumber(p[6]) or plan.rest, last = p[7] or "", step = (p[8] and p[8] ~= "") and tenths(p[8]) or 25, timed = timed, done = 0 }
    elseif p[1] == "LIB" then
      plan.lib[#plan.lib + 1] = { name = p[2], muscle = p[3] or "Other", timed = p[4] == "T", rest = tonumber(p[5]) or plan.rest,
        weight = tenths(p[6]), last = p[7] or "", step = (p[8] and p[8] ~= "") and tenths(p[8]) or 10 }
    end
  end
  return plan
end

LOG = nil
CURRENT = DIR .. "/current.txt"   -- the log of a workout still in progress (so leaving the app never splits it)
function set_current(path)
  if path then local f = io.open(CURRENT, "w") if f then f:write(path) f:close() end
  else pcall(function() os.remove(CURRENT) end) end
end
function read_lines(path)
  local t, f = {}, io.open(path, "r")
  if f then for l in f:lines() do t[#t + 1] = string.gsub(l, "\r", "") end f:close() end
  return t
end
function log(line)
  local f = io.open(LOG, "a")
  if f then f:write(line .. "\n") f:close() end
end

-- screens -------------------------------------------------------------------
function header(left, right)
  text(12, 8, left, GYM)
  if right then local w = tw(right) text(W - w - 12, 8, right, DIM) end
  rect(12, 30, W - 24, 1, FAINT)
end

function pick_session(plan)
  local sel = 1
  while true do
    clear()
    header("Gym", "Week " .. plan.week)
    local _, lh = tw("X")
    for i, s in ipairs(plan.sessions) do
      local y = 44 + (i - 1) * (lh + 16)
      if i == sel then rect(8, y - 6, W - 16, lh + 12, SEL) rect(8, y - 6, 3, lh + 12, GYM) end
      text(22, y, s.name, (i == sel and INK) or (s.done and FAINT) or DIM, i == sel and SEL)
      local n = s.done and "done this week" or (#s.ex .. " exercises")
      local w = tw(n) text(W - w - 20, y, n, DIM, i == sel and SEL)
    end
    centre(H - 22, "wheel to choose  ·  centre to start", FAINT)
    rb.lcd_update()
    local a = act(HZ)
    if is(a, "PLA_SCROLL_FWD", "PLA_SCROLL_FWD_REPEAT", "PLA_DOWN", "PLA_DOWN_REPEAT") then sel = math.min(#plan.sessions, sel + 1)
    elseif is(a, "PLA_SCROLL_BACK", "PLA_SCROLL_BACK_REPEAT", "PLA_UP", "PLA_UP_REPEAT") then sel = math.max(1, sel - 1)
    elseif is(a, "PLA_SELECT") then return plan.sessions[sel]
    elseif is(a, "PLA_CANCEL", "PLA_EXIT") then return nil end
  end
end

function pips(x, y, total, done)
  for i = 1, total do rect(x + (i - 1) * 16, y, 10, 10, i <= done and DONE or FAINT) end
end

-- music --------------------------------------------------------------------
-- Playback keeps going while GYM is open; these just steer it, so you never have to leave the app when a playlist runs out.
function audio(cmd) return pcall(function() rb.audio(cmd) end) end
function playing() local ok, st = pcall(function() return rb.audio("status") end) return ok and st and st % 2 == 1 and st < 3 end
function play_pause()
  local ok, st = pcall(function() return rb.audio("status") end)
  if ok and st and st >= 3 then audio("resume") elseif ok and st and st >= 1 then audio("pause") end
end
function shuffle_dir(dir)
  local ok = pcall(function()
    rb.playlist("insert_directory", dir, -6, false, true)   -- -6 = PLAYLIST_REPLACE
    rb.playlist("shuffle", rb.current_tick(), 0)
    rb.playlist("start", 0, 0, 0)
  end)
  rb.splash(HZ, ok and "Shuffling " .. dir or "Couldn't start that music")
end

-- weights move on the exercise's own grid: 26 + 2.5 is 27.5, not 28.5
function nudge(w, step, dir)
  local r = w % step
  if dir > 0 then return w - r + step end
  if r ~= 0 then return w - r end
  return math.max(0, w - step)
end
STEPS = { 25, 10, 5 }   -- 2.5, 1, 0.5 kg

function draw_set(sess, i, reps, weight, focus, step)
  local e = sess.ex[i]
  clear()
  header(sess.name, i .. " / " .. #sess.ex)
  local name1, name2 = e.name, nil
  if tw(e.name) > W - 24 then
    local cut = #e.name
    while cut > 1 and (tw(string.sub(e.name, 1, cut)) > W - 24 or string.sub(e.name, cut, cut) ~= " ") do cut = cut - 1 end
    if cut > 1 then name1, name2 = string.sub(e.name, 1, cut - 1), string.sub(e.name, cut + 1) end
  end
  text(12, 40, name1, INK)
  if name2 then text(12, 58, name2, INK) end
  text(12, name2 and 78 or 64, "Set " .. (e.done + 1) .. " of " .. e.sets, DIM)
  pips(W - 12 - e.sets * 16 + 6, name2 and 82 or 68, e.sets, e.done)
  -- weight (left) and reps (right)
  local s = 5
  local wy = 108
  if not e.timed then
    local ws = kg(weight)
    big(ws, 14, wy, s, focus == "w" and LIVE or INK)
    text(14 + big_w(ws, s) + 4, wy + s * 10 - 16, "kg", DIM)
    text(14, wy + s * 10 + 8, focus == "w" and ("wheel  ±" .. kg(step)) or "<<  weight", focus == "w" and LIVE or FAINT)
  end
  local rs = e.timed and mmss(reps) or tostring(reps)
  local rw = big_w(rs, s)
  big(rs, W - 14 - rw, wy, s, focus == "r" and LIVE or INK)
  local lab = (e.timed and "secs" or "reps") .. (focus == "r" and "  wheel" or "  >>")
  local lw = tw(lab) text(W - 14 - lw, wy + s * 10 + 8, lab, focus == "r" and LIVE or FAINT)
  if e.last ~= "" then centre(186, "Last time  " .. e.last, DIM) else centre(186, "First time", DIM) end
  centre(H - 40, e.done > 0 and "hold centre: fix last set  ·  play: music" or "play/pause: music", FAINT)
  centre(H - 22, "centre: done  ·  menu: exercise list", FAINT)
  rb.lcd_update()
end

function rest(secs, next_label)
  local ends = rb.current_tick() + secs * HZ
  while true do
    local lt = ends - rb.current_tick()
    if lt <= 0 then pcall(function() rb.backlight_on() end) beep(2) return end
    local left = (lt + HZ - 1) / HZ
    clear()
    header("REST", next_label)
    local s = 8
    local str = mmss(left)
    big(str, math.floor((W - big_w(str, s)) / 2), 64, s, LIVE)
    -- bar
    rect(24, 172, W - 48, 6, FAINT)
    rect(24, 172, math.min(W - 48, (W - 48) * lt / (secs * HZ)), 6, LIVE)
    centre(H - 22, "centre: skip  ·  wheel: +/- 15s", FAINT)
    rb.lcd_update()
    local a = act(HZ / 4)
    if is(a, "PLA_SELECT") then return
    elseif is(a, "PLA_SCROLL_FWD") then ends = ends + 15 * HZ secs = secs + 15
    elseif is(a, "PLA_SCROLL_BACK") then ends = ends - 15 * HZ end
  end
end

-- returns "save", "discard" or nil (keep going). With nothing ticked there is nothing to save.
function confirm_finish(sets_done)
  while true do
    clear()
    header("FINISH?", sets_done .. " sets logged")
    if sets_done > 0 then
      centre(64, "centre: save workout", INK)
      centre(92, ">> : leave, carry on later", DIM)
      centre(120, "<< : throw it away", DIM)
      centre(148, "menu: keep going", DIM)
    else
      centre(90, "nothing logged yet", DIM)
      centre(118, "centre: leave  ·  menu: keep going", DIM)
    end
    rb.lcd_update()
    local a = act(HZ)
    if is(a, "PLA_SELECT") then return sets_done > 0 and "save" or "discard" end
    if sets_done > 0 and is(a, "PLA_LEFT") then return "discard" end
    if sets_done > 0 and is(a, "PLA_RIGHT") then return "later" end
    if is(a, "PLA_CANCEL", "PLA_EXIT", "PLA_UP") then return nil end
  end
end

function summary(sess, sets_done, volume, mins)
  clear()
  header("DONE", sess.name)
  local s = 7
  local str = tostring(sets_done)
  big(str, math.floor((W - big_w(str, s)) / 2), 50, s, INK)
  centre(130, "sets", DIM)
  centre(160, kg(volume) .. " kg moved  ·  " .. mins .. " min", INK)
  centre(H - 22, "plug in at home to send it to Reps", FAINT)
  rb.lcd_update()
  rb.sleep(HZ)
  rb.button_clear_queue()
  rb.button_get_w_tmo(HZ * 30)
end

-- a scrolling list. rows = { {main, sub, colour} }; returns index, or nil on menu; hold centre returns index, "hold"
function list(title, right, rows, sel, hint)
  sel = math.max(1, math.min(sel or 1, #rows))
  local rowh, top = 40, 38
  local per = (H - top - 26) / rowh
  while true do
    clear()
    header(title, right)
    local first = math.max(1, math.min(sel - per + 1 + (sel < #rows and 1 or 0), #rows - per + 1))
    if first < 1 then first = 1 end
    for i = first, math.min(#rows, first + per - 1) do
      local r, y = rows[i], top + (i - first) * rowh
      if i == sel then rect(6, y, W - 12, rowh - 4, SEL) rect(6, y, 3, rowh - 4, GYM) end
      text(16, y + 3, r[1], i == sel and INK or (r[3] or DIM), i == sel and SEL)
      if r[2] and r[2] ~= "" then text(16, y + 20, r[2], r[4] or FAINT, i == sel and SEL) end
    end
    centre(H - 22, hint or "centre: choose  ·  menu: back", FAINT)
    rb.lcd_update()
    local a = act(HZ)
    if is(a, "PLA_SCROLL_FWD", "PLA_SCROLL_FWD_REPEAT", "PLA_DOWN", "PLA_DOWN_REPEAT") then sel = math.min(#rows, sel + 1)
    elseif is(a, "PLA_SCROLL_BACK", "PLA_SCROLL_BACK_REPEAT") then sel = math.max(1, sel - 1)
    elseif is(a, "PLA_SELECT_REPEAT") then
      rb.button_clear_queue() return sel, "hold"
    elseif is(a, "PLA_SELECT") then
      -- a quick press chooses; holding for half a second means "hold"
      local t, held = rb.current_tick() + HZ / 2, false
      while rb.current_tick() < t do
        local b = act(HZ / 10)
        if is(b, "PLA_SELECT_REPEAT") then held = true break end
        if is(b, "PLA_SELECT_REL") then break end
      end
      rb.button_clear_queue()
      if held then return sel, "hold" end
      return sel
    elseif is(a, "PLA_CANCEL", "PLA_EXIT", "PLA_UP") then return nil end
  end
end

-- choose an exercise from the library: muscle group first, then the exercise. "Type a name" at the end.
function pick_library(plan, title)
  local groups, seen = {}, {}
  for _, x in ipairs(plan.lib) do if not seen[x.muscle] then seen[x.muscle] = true groups[#groups + 1] = x.muscle end end
  local grows = {}
  for _, g in ipairs(groups) do grows[#grows + 1] = { g, "" } end
  grows[#grows + 1] = { "Type a name", "" }
  local gsel = 1
  while true do
    local g = list(title, "muscle group", grows, gsel)
    if not g then return nil end
    gsel = g
    if g == #grows then
      local ok, name = pcall(function() return rb.kbd_input("") end)
      if ok and name and name ~= "" then return { name = name, muscle = "Mine", timed = false, rest = plan.rest } end
    else
      local items, rows = {}, {}
      for _, x in ipairs(plan.lib) do if x.muscle == groups[g] then items[#items + 1] = x rows[#rows + 1] = { x.name, x.last ~= "" and ("last " .. x.last) or "" } end end
      local i = list(groups[g], #items .. " exercises", rows, 1)
      if i then return items[i] end
    end
  end
end

function new_ex(x, like)
  return { name = x.name, sets = like and like.sets or 3, reps = like and like.reps or (x.timed and 30 or 10),
    weight = x.weight or 0, rest = x.rest or 90, last = x.last or "", step = x.step or 10, timed = x.timed, done = 0 }
end

function run_session(plan, sess, resume)
  mkdir(DIR) mkdir(LOGDIR)
  local started = os.time()
  LOG = LOGDIR .. "/" .. tostring(started) .. ".txt"
  local opened = false            -- the log file is only made once a set is ticked
  local function note(line)
    if not opened then log("START|" .. started .. "|" .. sess.name .. "|" .. plan.week .. "|" .. plan.prog) opened = true set_current(LOG) end
    log(line)
  end
  local sets_done, volume, choice = 0, 0, nil
  if resume then
    -- carry on: replay the unfinished log onto this session
    LOG, opened = resume.path, true
    started = tonumber(resume.lines[1] and split(resume.lines[1])[2]) or started
    local function find(name) for _, e in ipairs(sess.ex) do if e.name == name then return e end end end
    for _, l in ipairs(resume.lines) do
      local p = split(l)
      if p[1] == "ADD" and not find(p[2]) then
        local x for _, y in ipairs(plan.lib) do if y.name == p[2] then x = y end end
        sess.ex[#sess.ex + 1] = new_ex(x or { name = p[2], timed = false })
      elseif p[1] == "SWAP" then
        for k, e in ipairs(sess.ex) do if e.name == p[3] then
          local x for _, y in ipairs(plan.lib) do if y.name == p[2] then x = y end end
          local sw = new_ex(x or { name = p[2], timed = false }, e) sw.swappedFrom = e.name sess.ex[k] = sw end end
      elseif p[1] == "SET" then
        local e = find(p[2])
        if e then
          e.done = math.max(e.done, tonumber(p[3]) or 0)
          local r = p[4] or "0" if string.sub(r, 1, 1) == "T" then r = string.sub(r, 2) end
          e.reps, e.weight, e.lastReps, e.lastWeight = tonumber(r) or e.reps, tenths(p[5]), tonumber(r) or 0, tenths(p[5])
          sets_done = sets_done + 1
          if not e.timed then volume = volume + (tonumber(r) or 0) * tenths(p[5]) end
        end
      elseif p[1] == "FIX" then
        local e = find(p[2])
        if e and not e.timed then volume = volume - (e.lastReps or 0) * (e.lastWeight or 0) + (tonumber(p[4]) or 0) * tenths(p[5]) end
        if e then e.lastReps, e.lastWeight = tonumber(p[4]) or 0, tenths(p[5]) end
      end
    end
  end
  local sel = 1

  -- one exercise: sets until it's done or menu goes back to the list
  -- one exercise: sets until it's done or menu goes back to the list
  -- << picks weight (press again to change the step), >> picks reps, the wheel changes the picked one
  local function do_exercise(i)
    local e = sess.ex[i]
    local reps, weight = e.reps, e.weight
    local focus = e.timed and "r" or "w"
    local step = e.step or 25
    while e.done < e.sets do
      draw_set(sess, i, reps, weight, focus, step)
      local a = act(HZ)
      local up = is(a, "PLA_SCROLL_FWD", "PLA_SCROLL_FWD_REPEAT")
      local down = is(a, "PLA_SCROLL_BACK", "PLA_SCROLL_BACK_REPEAT")
      if (up or down) and focus == "w" then weight = nudge(weight, step, up and 1 or -1)
      elseif up then reps = reps + (e.timed and 5 or 1)
      elseif down then reps = math.max(0, reps - (e.timed and 5 or 1))
      elseif is(a, "PLA_LEFT") and not e.timed then
        if focus == "w" then
          local k = 1
          for j, v in ipairs(STEPS) do if v == step then k = j end end
          step = STEPS[k % #STEPS + 1]
          rb.splash(HZ / 2, "Steps of " .. kg(step) .. " kg")
        end
        focus = "w"
      elseif is(a, "PLA_RIGHT") then focus = "r"
      elseif is(a, "PLA_DOWN") then play_pause()
      elseif is(a, "PLA_SELECT_REPEAT") and e.done > 0 then
        -- fix the last ticked set: wheel/<< >> edit it, centre saves
        rb.button_clear_queue()
        local fr, fw, ff = e.lastReps or reps, e.lastWeight or weight, focus
        while true do
          clear()
          header("FIX SET " .. e.done, e.name)
          centre(60, "Was " .. kg(e.lastWeight or 0) .. " kg x " .. (e.lastReps or 0), DIM)
          local fs = kg(fw) .. " x " .. fr
          big(kg(fw), 20, 100, 5, ff == "w" and LIVE or INK)
          local rs = tostring(fr) big(rs, W - 20 - big_w(rs, 5), 100, 5, ff == "r" and LIVE or INK)
          centre(H - 40, "<< weight  ·  >> reps  ·  wheel changes", FAINT)
          centre(H - 22, "centre: save  ·  menu: cancel", FAINT)
          rb.lcd_update()
          local b = act(HZ)
          local u, d = is(b, "PLA_SCROLL_FWD", "PLA_SCROLL_FWD_REPEAT"), is(b, "PLA_SCROLL_BACK", "PLA_SCROLL_BACK_REPEAT")
          if (u or d) and ff == "w" then fw = nudge(fw, step, u and 1 or -1)
          elseif u then fr = fr + 1 elseif d then fr = math.max(0, fr - 1)
          elseif is(b, "PLA_LEFT") then ff = "w" elseif is(b, "PLA_RIGHT") then ff = "r"
          elseif is(b, "PLA_SELECT") then
            if not e.timed then volume = volume - (e.lastReps or 0) * (e.lastWeight or 0) + fr * fw end
            note("FIX|" .. e.name .. "|" .. e.done .. "|" .. fr .. "|" .. kg(fw) .. "|" .. os.time())
            e.lastReps, e.lastWeight = fr, fw
            rb.splash(HZ, "Set " .. e.done .. " fixed")
            break
          elseif is(b, "PLA_CANCEL", "PLA_EXIT", "PLA_UP") then break end
        end
      elseif is(a, "PLA_SELECT") then
        e.done = e.done + 1
        sets_done = sets_done + 1
        if not e.timed then volume = volume + reps * weight end
        note("SET|" .. e.name .. "|" .. e.done .. "|" .. (e.timed and ("T" .. reps) or reps) .. "|" .. kg(weight) .. "|" .. os.time())
        e.weight, e.reps = weight, reps           -- next set starts from what you just did
        e.lastWeight, e.lastReps = weight, reps
        local nxt
        for j = 1, #sess.ex do if sess.ex[j].done < sess.ex[j].sets and j ~= i then nxt = sess.ex[j].name break end end
        if e.done < e.sets then rest(e.rest, "set " .. (e.done + 1) .. " of " .. e.sets)
        elseif nxt then rest(e.rest, "next: " .. nxt) end
      elseif is(a, "PLA_CANCEL", "PLA_EXIT", "PLA_UP") then return end
    end
  end

  local function music()
    local rows = { { "Play / pause", "" }, { "Next song", "" }, { "Previous song", "" },
      { "Shuffle my Gym songs", "/Music/Gym" }, { "Shuffle all music", "everything on the iPod" } }
    local sel = 1
    while true do
      local k = list("MUSIC", "keeps playing in GYM", rows, sel, "centre: do it  ·  menu: back")
      if not k then return end
      sel = k
      if k == 1 then play_pause() elseif k == 2 then audio("next") elseif k == 3 then audio("prev")
      elseif k == 4 then shuffle_dir("/Music/Gym") elseif k == 5 then shuffle_dir("/") end
    end
  end

  while true do
    local rows, left = {}, 0
    for _, e in ipairs(sess.ex) do
      local plan_txt = e.timed and (e.sets .. " x " .. mmss(e.reps)) or (e.sets .. " x " .. e.reps .. (e.weight > 0 and ("  @ " .. kg(e.weight) .. " kg") or ""))
      local status
      if e.done >= e.sets then status = "done  " .. e.done .. " sets" elseif e.done > 0 then status = e.done .. " of " .. e.sets .. " done" else status = e.last ~= "" and ("last " .. e.last) or "first time" end
      if e.done < e.sets then left = left + 1 end
      rows[#rows + 1] = { e.name, plan_txt .. "   " .. status, e.done >= e.sets and FAINT or DIM, e.done >= e.sets and FAINT or DIM }
    end
    rows[#rows + 1] = { "+ Add an exercise", "", DIM }
    rows[#rows + 1] = { "Music", "next song, shuffle, pause", DIM }
    rows[#rows + 1] = { "Finish workout", sets_done .. " sets logged", DIM }
    -- start on the first exercise not yet finished
    if sess.ex[sel] and sess.ex[sel].done >= sess.ex[sel].sets then
      for j = 1, #sess.ex do if sess.ex[j].done < sess.ex[j].sets then sel = j break end end
    end
    local i, how = list(sess.name, left .. " to go", rows, sel, "centre: start  ·  hold centre: swap")
    if not i or i == #rows then
      choice = confirm_finish(sets_done)
      if choice then break end
    elseif i == #rows - 1 then
      music()
    elseif i == #rows - 2 then
      local x = pick_library(plan, "Add an exercise")
      if x then
        sess.ex[#sess.ex + 1] = new_ex(x)
        note("ADD|" .. x.name)
        sel = #sess.ex
      end
    elseif how == "hold" then
      local old = sess.ex[i]
      local x = pick_library(plan, "Swap " .. old.name)
      if x then
        local swapped = new_ex(x, old)
        swapped.swappedFrom = old.name
        sess.ex[i] = swapped
        note("SWAP|" .. x.name .. "|" .. old.name)
        sel = i
      end
    else
      sel = i
      do_exercise(i)
    end
  end
  if choice == "later" then
    rb.splash(HZ * 2, "Saved so far. Open GYM to carry on.")
    return
  end
  set_current(nil)
  if choice == "discard" then
    if opened then log("DISCARD|" .. os.time()) pcall(function() os.remove(LOG) end) end
    rb.splash(HZ * 2, sets_done > 0 and "Thrown away. Nothing will go to Reps." or "Nothing saved.")
    return
  end
  log("END|" .. os.time())
  summary(sess, sets_done, volume, string.format("%d", (os.time() - started + 30 - (os.time() - started + 30) % 60) / 60))
end

-- main ----------------------------------------------------------------------
-- Backlight follows the iPod's own setting (Settings > Display > Backlight). Forcing it on drained the battery.
-- The wheel wakes it; the rest timer lights it again when it ends.
local ok, err = pcall(function()
  local plan = load_plan()
  if #plan.sessions == 0 then rb.splash(4 * HZ, "No plan yet. Plug in and run the sync.") return end
  -- a workout left part-way through? offer to carry on with it
  local cf = io.open(CURRENT, "r")
  local path = cf and cf:read("*l") cf = cf and cf:close()
  if path then
    local lines = read_lines(path)
    local first = lines[1] and split(lines[1]) or {}
    local done = false
    for _, l in ipairs(lines) do if string.sub(l, 1, 3) == "END" or string.sub(l, 1, 7) == "DISCARD" then done = true end end
    if first[1] == "START" and not done then
      for _, s in ipairs(plan.sessions) do
        if s.name == first[3] then
          local n = 0 for _, l in ipairs(lines) do if string.sub(l, 1, 3) == "SET" then n = n + 1 end end
          while true do
            clear() header("CARRY ON?", s.name)
            centre(80, n .. " sets already logged", INK)
            centre(110, "centre: carry on", DIM)
            centre(134, "menu: start something else", DIM)
            rb.lcd_update()
            local a = act(HZ)
            if is(a, "PLA_SELECT") then run_session(plan, s, { path = path, lines = lines }) return end
            if is(a, "PLA_CANCEL", "PLA_EXIT", "PLA_UP") then break end
          end
        end
      end
    end
  end
  local sess = pick_session(plan)
  if sess then run_session(plan, sess) end
end)
if not ok then rb.splash(5 * HZ, "GYM error: " .. tostring(err)) end
