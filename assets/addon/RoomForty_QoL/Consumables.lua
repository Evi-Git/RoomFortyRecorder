-- [RoomForty_QoL] Consumable Drop Notices: RF40 QOL_DROP comms, Glass banner & TTS (Wave 6.4a).

local RF = _G.RoomForty
local QoL = RF.QoL
local Consumables = {}
QoL.Consumables = Consumables

local VALID_KINDS = { soulwell = true, feast = true, cauldron = true, repair = true }
local KIND_KEYS = {
  soulwell = "qol.consumableSoulwell",
  feast = "qol.consumableFeast",
  cauldron = "qol.consumableCauldron",
  repair = "qol.consumableRepair",
}
local FALLBACK_ICON = "Interface\\Icons\\INV_Misc_Food_15"
local TEST_SPELL_ID = 1259659
local TEST_SPELL_LABEL = "Silvermoon Parade"

Consumables.SPELLS = {
  -- Soulwell
  [29893] = { kind = "soulwell", label = "Soulwell" },
  -- Repair
  [453942] = { kind = "repair", label = "Algari Repair Bot 11O" },
  [199109] = { kind = "repair", label = "Auto-Hammer" },
  [67826] = { kind = "repair", label = "Jeeves" },
  [157066] = { kind = "repair", label = "Walter" },
  [54711] = { kind = "repair", label = "Scrapbot" },
  [44389] = { kind = "repair", label = "Field Repair Bot 110G" },
  [22700] = { kind = "repair", label = "Field Repair Bot 74A" },
  -- Feasts (Midnight 12.0 + 12.1, standard + Hearty)
  [1259656] = { kind = "feast", label = "Blooming Feast" },
  [1259657] = { kind = "feast", label = "Quel'dorei Medley" },
  [1259658] = { kind = "feast", label = "Harandar Celebration" },
  [1259659] = { kind = "feast", label = "Silvermoon Parade" },
  [1278895] = { kind = "feast", label = "Hearty Silvermoon Parade" },
  [1278909] = { kind = "feast", label = "Hearty Blooming Feast" },
  [1278915] = { kind = "feast", label = "Hearty Quel'dorei Medley" },
  [1278929] = { kind = "feast", label = "Hearty Harandar Celebration" },
  [1296432] = { kind = "feast", label = "Amani Cornucopia" },
  [1296433] = { kind = "feast", label = "Loa's Gathering" },
  [1296434] = { kind = "feast", label = "Feast of Knowledge" },
  [1303407] = { kind = "feast", label = "Hearty Amani Cornucopia" },
  [1303408] = { kind = "feast", label = "Hearty Loa's Gathering" },
  [1303409] = { kind = "feast", label = "Hearty Feast of Knowledge" },
  -- Feasts (TWW, standard + Hearty)
  [457283] = { kind = "feast", label = "Feast of the Divine Day" },
  [457285] = { kind = "feast", label = "Feast of the Midnight Masquerade" },
  [457302] = { kind = "feast", label = "The Sushi Special" },
  [462211] = { kind = "feast", label = "Hearty Sushi Special" },
  [462212] = { kind = "feast", label = "Hearty Feast of the Divine Day" },
  [462213] = { kind = "feast", label = "Hearty Feast of the Midnight Masquerade" },
  -- Cauldrons (Midnight 12.0/12.1, quality ranks 1-2)
  [1240019] = { kind = "cauldron", label = "Cauldron of Sin'dorei Flasks", preferLabel = true },
  [1240195] = { kind = "cauldron", label = "Cauldron of Sin'dorei Flasks", preferLabel = true },
  [1240225] = { kind = "cauldron", label = "Voidlight Potion Cauldron", preferLabel = true },
  [1240267] = { kind = "cauldron", label = "Voidlight Potion Cauldron", preferLabel = true },
  -- Cauldrons (TWW, quality ranks 1-3)
  [432877] = { kind = "cauldron", label = "Algari Flask Cauldron", preferLabel = true },
  [432878] = { kind = "cauldron", label = "Algari Flask Cauldron", preferLabel = true },
  [432879] = { kind = "cauldron", label = "Algari Flask Cauldron", preferLabel = true },
  [433292] = { kind = "cauldron", label = "Algari Potion Cauldron", preferLabel = true },
  [433293] = { kind = "cauldron", label = "Algari Potion Cauldron", preferLabel = true },
  [433294] = { kind = "cauldron", label = "Algari Potion Cauldron", preferLabel = true },
}

local seenNotices, seenCount, banner, noticeGen, previewActive = {}, 0, nil, 0, false
local testActive = false

function Consumables.RegisterSpell(spellId, kind, label)
  local sid = RF.SafeNumber(spellId)
  if not sid or sid <= 0 or not VALID_KINDS[kind] or type(label) ~= "string" or label == "" then
    return false
  end
  Consumables.SPELLS[sid] = { kind = kind, label = label }
  return true
end

function Consumables.LookupSpell(spellId)
  if RF.IsSecret(spellId) then return nil end
  local sid = RF.SafeNumber(spellId)
  return sid and Consumables.SPELLS[sid] or nil
end

function Consumables.IsTypeEnabled(kind)
  local typeKey = KIND_KEYS[kind]
  if not typeKey or not QoL.IsEnabled() or QoL.Get("qol.consumablesEnabled", true) ~= true then
    return false
  end
  return QoL.Get(typeKey, true) == true
end

function Consumables.FormatNoticeText(caster, label)
  local who, item = QoL.ShortName(caster), RF.SafeString(label, "")
  return (who ~= "") and (who .. " dropped " .. item) or (item .. " dropped")
end

function Consumables.ShouldDedupe(casterKey, kind, now, ttl)
  local window, t = tonumber(ttl) or 3, tonumber(now) or RF.Now()
  local key = tostring(casterKey or "") .. ":" .. tostring(kind or "")
  local prev = seenNotices[key]
  if prev and (t - prev) < window then return true end
  if seenCount > 32 then
    local kept = 0
    for k, ts in pairs(seenNotices) do
      if (t - ts) >= window then seenNotices[k] = nil else kept = kept + 1 end
    end
    seenCount = kept
  end
  if seenNotices[key] == nil then seenCount = seenCount + 1 end
  seenNotices[key] = t
  return false
end

function Consumables.SanitizeText(raw, maxLen)
  if RF.IsSecret(raw) or type(raw) ~= "string" then return "" end
  local s = string.gsub(raw, "|T.-|t", "")
  s = string.gsub(s, "|A.-|a", "")
  s = string.gsub(s, "|K.-|k", "")
  s = string.gsub(s, "|H.-|h", "")
  s = string.gsub(s, "|h", "")
  s = string.gsub(s, "|c%x%x%x%x%x%x%x%x", "")
  s = string.gsub(s, "|r", "")
  s = string.gsub(s, "|n", " ")
  s = string.gsub(s, "|", "")
  s = string.gsub(s, "%c", "")
  s = RF.Trim(s)
  if type(maxLen) == "number" and maxLen > 0 then
    local cap = math.floor(maxLen)
    if cap <= 0 then return "" end
    if #s > cap then
      local nextByte = string.byte(s, cap + 1)
      if nextByte and nextByte >= 128 and nextByte < 192 then
        while cap > 0 do
          local b = string.byte(s, cap)
          if not b or b < 128 then break end
          cap = cap - 1
          if b >= 192 then break end
        end
      end
      s = RF.Trim(string.sub(s, 1, cap))
    end
  end
  return s
end

function Consumables.ResolveSpellLabel(spellId)
  local entry = Consumables.LookupSpell(spellId)
  if not entry then return nil end
  if entry.preferLabel == true then return entry.label end
  local sid = RF.SafeNumber(spellId)
  if sid and type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
    local ok, name = pcall(C_Spell.GetSpellName, sid)
    if ok and not RF.IsSecret(name) and type(name) == "string" and name ~= "" then
      local clean = Consumables.SanitizeText(name, 64)
      if clean ~= "" then return clean end
    end
  end
  return entry.label
end

function Consumables.ValidatePayload(payload)
  if type(payload) ~= "table" or RF.IsSecret(payload.k) or not VALID_KINDS[payload.k] then return false end
  local sid = RF.SafeNumber(payload.s)
  if not sid or sid <= 0 or sid ~= math.floor(sid) then return false end
  local entry = Consumables.LookupSpell(sid)
  if not entry or entry.kind ~= payload.k then return false end
  if RF.IsSecret(payload.n) or type(payload.n) ~= "string" or RF.Trim(payload.n) == "" then return false end
  if RF.IsSecret(payload.c) or type(payload.c) ~= "string" or Consumables.SanitizeText(QoL.ShortName(payload.c), 24) == "" then
    return false
  end
  return true
end

local BANNER_MIN_WIDTH, BANNER_MAX_WIDTH = 240, 760
local BANNER_PADDING = 1 + 2 + 8 + 28 + 10 + 14 -- edge, stripe, gap, icon, gap, right side

--- Fit the banner to its text, so names are never cut off.
local function fitBanner()
  local measure = banner.text.GetUnboundedStringWidth or banner.text.GetStringWidth
  local width = measure(banner.text) + BANNER_PADDING
  banner:SetWidth(math.max(BANNER_MIN_WIDTH, math.min(BANNER_MAX_WIDTH, width)))
end

local function styleBanner()
  if not banner or not RF.Theme then return end
  local fontSize = tonumber(QoL.Get("qol.consumableFontSize", 22)) or 22
  RF.Theme.ApplyBackdrop(banner, "bgShell", "accentCyan")
  local cyan = RF.Theme.GetColor("accentCyan", "accentCyan")
  banner.stripe:SetColorTexture(cyan[1], cyan[2], cyan[3], cyan[4] or 1)
  RF.Theme.ApplyIconCrop(banner.icon)
  RF.Theme.StyleFontString(banner.text, fontSize, "textPrimary", "hud")
end

function Consumables.GetBanner()
  if banner or not RF.IsWoW then return banner end
  banner = CreateFrame("Frame", "RoomFortyQoLNoticeBanner", UIParent, "BackdropTemplate")
  banner:SetSize(360, 44)
  banner:SetFrameStrata("HIGH")
  banner:Hide()
  banner.stripe = banner:CreateTexture(nil, "ARTWORK")
  banner.stripe:SetPoint("TOPLEFT", banner, "TOPLEFT", 1, -1)
  banner.stripe:SetPoint("BOTTOMLEFT", banner, "BOTTOMLEFT", 1, 1)
  banner.stripe:SetWidth(2)
  banner.icon = banner:CreateTexture(nil, "ARTWORK")
  banner.icon:SetSize(28, 28)
  banner.icon:SetPoint("LEFT", banner.stripe, "RIGHT", 8, 0)
  banner.icon:SetTexture(FALLBACK_ICON)
  banner.text = banner:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  banner.text:SetPoint("LEFT", banner.icon, "RIGHT", 10, 0)
  banner.text:SetPoint("RIGHT", banner, "RIGHT", -10, 0)
  banner.text:SetJustifyH("LEFT")
  banner.text:SetWordWrap(false)
  styleBanner()
  if RF.Mover and type(RF.Mover.RegisterAnchor) == "function" then
    RF.Mover.RegisterAnchor("qolNotice", banner, {
      label = "Consumable Notice", point = "TOP", relPoint = "CENTER", savePoint = "TOP", x = 0, y = 140,
    })
  end
  return banner
end

function Consumables.RefreshBanner()
  if banner then
    styleBanner()
    fitBanner()
  end
end

--- The sample notice is gone (timed out, stopped, or replaced by a real one).
local function testEnded()
  testActive = false
  if RF.Widgets then RF.Widgets.HideTestBar("qol") end
end

function Consumables.HideBanner()
  noticeGen = noticeGen + 1
  previewActive = false
  testEnded()
  if banner and not (RF.Mover and RF.Mover.IsUnlocked and RF.Mover.IsUnlocked()) then banner:Hide() end
end

local function showBannerNotice(spellId, text, timed)
  if not RF.IsWoW then return end
  local b = Consumables.GetBanner()
  if not b then return end
  styleBanner()
  local iconTex = FALLBACK_ICON
  if type(C_Spell) == "table" and type(C_Spell.GetSpellTexture) == "function" and spellId then
    local ok, tex = pcall(C_Spell.GetSpellTexture, spellId)
    if ok and tex and not RF.IsSecret(tex) then iconTex = tex end
  end
  b.icon:SetTexture(iconTex)
  b.text:SetText(text)
  fitBanner()
  b:Show()
  noticeGen = noticeGen + 1
  local gen = noticeGen
  if timed and type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    C_Timer.After(tonumber(QoL.Get("qol.consumableDuration", 5)) or 5, function()
      if noticeGen ~= gen then return end
      testEnded()
      if not previewActive and banner and not (RF.Mover and RF.Mover.IsUnlocked and RF.Mover.IsUnlocked()) then
        banner:Hide()
      end
    end)
  end
end

local function presentNotice(payload, isTest)
  local text = Consumables.FormatNoticeText(payload.c, payload.n)
  if not isTest then testEnded() end
  showBannerNotice(payload.s, text, true)
  if QoL.Get("qol.consumableTts", false) == true and RF.Audio and type(RF.Audio.Speak) == "function" then
    RF.Audio.Speak(text, { module = "QoL" })
  end
  return text
end

function Consumables.HandleSpellCast(unit, spellId, now)
  if not QoL.IsEnabled() or (type(InCombatLockdown) == "function" and InCombatLockdown())
    or RF.IsSecret(unit) or type(unit) ~= "string" or RF.IsSecret(spellId) then return false end
  if unit ~= "player" and not string.match(unit, "^party%d+$") and not string.match(unit, "^raid%d+$") then return false end
  local entry = Consumables.LookupSpell(spellId)
  if not entry then return false end
  local sid = RF.SafeNumber(spellId)
  local resolvedName = Consumables.ResolveSpellLabel(sid) or entry.label
  local casterShort = (unit == "player") and QoL.ShortName(RF.GetPlayerNameRealm())
    or (type(UnitName) == "function" and QoL.ShortName(UnitName(unit)) or "")
  casterShort = Consumables.SanitizeText(casterShort, 24)
  if unit == "player" and casterShort == "" then casterShort = "Player" end
  if casterShort == "" then return false end
  local payload = { k = entry.kind, s = sid, n = resolvedName, c = casterShort }
  local inAnyGroup = type(IsInGroup) == "function"
    and (IsInGroup() or (LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE)))
  if unit == "player" and inAnyGroup and RF.Comms then
    local locked = (RF.Comms.IsLockedDown and RF.Comms.IsLockedDown()) or (RF.Comms.IsLocked and RF.Comms.IsLocked())
    if not locked and type(RF.Comms.Send) == "function" then RF.Comms.Send("QOL_DROP", payload) end
  end
  if Consumables.IsTypeEnabled(entry.kind) and not Consumables.ShouldDedupe(RF.AddonKey(casterShort), entry.kind, now) then
    presentNotice(payload)
    return true
  end
  return false
end

function Consumables.HandleCommsDrop(payload, _, now)
  if not Consumables.ValidatePayload(payload) or not Consumables.IsTypeEnabled(payload.k) then return false end
  local label = Consumables.ResolveSpellLabel(payload.s)
  local caster = Consumables.SanitizeText(QoL.ShortName(payload.c), 24)
  if not label or caster == "" then return false end
  if Consumables.ShouldDedupe(RF.AddonKey(caster), payload.k, now) then return false end
  presentNotice({ k = payload.k, s = RF.SafeNumber(payload.s), n = label, c = caster })
  return true
end

function Consumables.ShowTestNotice()
  testActive = true
  -- Before the notice speaks: taking the bar stops a running /rf test, which clears the voice.
  if RF.Widgets then RF.Widgets.ShowTestBar("qol", "NOTICE TEST RUNNING", Consumables.CancelTest) end
  return presentNotice({ k = "feast", s = TEST_SPELL_ID, n = TEST_SPELL_LABEL, c = "Room Forty" }, true)
end

--- Stop the sample notice at once, voice included. False when none is showing.
function Consumables.CancelTest()
  if not testActive then return false end
  Consumables.HideBanner()
  if QoL.Get("qol.consumableTts", false) == true and RF.Audio then RF.Audio.ClearTTSQueue() end
  return true
end

--- `/rf qol test [cancel]`: show the sample, or stop it when it is already up.
function Consumables.HandleTestCommand(arg)
  if RF.IsCancelWord(arg) then
    if not Consumables.CancelTest() then RF.Print("No notice test is running.") end
  elseif not Consumables.CancelTest() then
    Consumables.ShowTestNotice()
  end
end

function Consumables.ResetForTests()
  seenNotices, seenCount, noticeGen, previewActive, testActive = {}, 0, 0, false, false
end

if RF.IsWoW then
  if RF.Comms and type(RF.Comms.RegisterHandler) == "function" then
    RF.Comms.RegisterHandler("QOL_DROP", Consumables, function(_, payload, sender)
      Consumables.HandleCommsDrop(payload, sender)
    end)
  end
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("UNIT_SPELLCAST_SUCCEEDED")
  frame:RegisterEvent("PLAYER_REGEN_DISABLED")
  frame:SetScript("OnEvent", function(_, event, arg1, _, arg3)
    if event == "PLAYER_LOGIN" then Consumables.GetBanner()
    elseif event == "UNIT_SPELLCAST_SUCCEEDED" then Consumables.HandleSpellCast(arg1, arg3)
    elseif event == "PLAYER_REGEN_DISABLED" and previewActive then Consumables.HideBanner() end
  end)
  RF.RegisterCallback("PREVIEW_ENTERED", Consumables, function()
    testEnded()
    previewActive = true
    showBannerNotice(TEST_SPELL_ID, Consumables.FormatNoticeText("Room Forty", TEST_SPELL_LABEL), false)
  end)
  RF.RegisterCallback("PREVIEW_EXITED", Consumables, function()
    if previewActive then Consumables.HideBanner() end
  end)
  RF.RegisterCallback("QOL_TEST_NOTICE", Consumables, function(_, arg) Consumables.HandleTestCommand(arg) end)
  RF.RegisterCallback("SETTING_CHANGED", Consumables, function(_, key)
    local k = tostring(key or "")
    if string.sub(k, 1, 4) == "qol." or string.sub(k, 1, 5) == "core." then Consumables.RefreshBanner() end
  end)
  RF.RegisterCallback("PROFILE_CHANGED", Consumables, function() Consumables.RefreshBanner() end)
end

return Consumables
