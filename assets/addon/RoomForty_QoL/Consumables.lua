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
local TEST_SPELL_ID = 455960

Consumables.SPELLS = {
  -- Soulwell
  [29893] = { kind = "soulwell", label = "Soulwell" },
  -- Repair
  [67826] = { kind = "repair", label = "Jeeves" },
  [199109] = { kind = "repair", label = "Auto-Hammer" },
  [157066] = { kind = "repair", label = "Walter" },
  [54711] = { kind = "repair", label = "Scrapbot" },
  [44389] = { kind = "repair", label = "Field Repair Bot 110G" },
  [22700] = { kind = "repair", label = "Field Repair Bot 74A" },
  -- Feasts (TWW & Midnight + Dragonflight / Shadowlands)
  [455960] = { kind = "feast", label = "Feast of the Divine Day" },
  [455959] = { kind = "feast", label = "Feast of the Midnight Masquerade" },
  [455961] = { kind = "feast", label = "Beledar's Bounty" },
  [457285] = { kind = "feast", label = "Hearty Feast of the Divine Day" },
  [457284] = { kind = "feast", label = "Hearty Feast of the Midnight Masquerade" },
  [457286] = { kind = "feast", label = "Hearty Beledar's Bounty" },
  [462211] = { kind = "feast", label = "Outsider's Provisions" },
  [382427] = { kind = "feast", label = "Grand Banquet of the Kalu'ak" },
  [382423] = { kind = "feast", label = "Yusa's Hearty Stew" },
  [308458] = { kind = "feast", label = "Surprisingly Palatable Feast" },
  [308462] = { kind = "feast", label = "Feast of Gluttonous Hedonism" },
  -- Cauldrons
  [432877] = { kind = "cauldron", label = "Algari Flask Cauldron" },
  [432878] = { kind = "cauldron", label = "Fleeting Flask Cauldron" },
  [433292] = { kind = "cauldron", label = "Algari Potion Cauldron" },
  [370672] = { kind = "cauldron", label = "Draconic Phial Cauldron" },
  [370673] = { kind = "cauldron", label = "Potion Cauldron of Power" },
  [307157] = { kind = "cauldron", label = "Eternal Cauldron" },
}

local seenNotices, seenCount, banner, noticeGen, previewActive = {}, 0, nil, 0, false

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

function Consumables.ValidatePayload(payload)
  if type(payload) ~= "table" or RF.IsSecret(payload.k) or not VALID_KINDS[payload.k] then return false end
  local sid = RF.SafeNumber(payload.s)
  if not sid or sid <= 0 or sid ~= math.floor(sid) then return false end
  if RF.IsSecret(payload.n) or type(payload.n) ~= "string" or RF.Trim(payload.n) == "" then return false end
  if RF.IsSecret(payload.c) or type(payload.c) ~= "string" or RF.Trim(payload.c) == "" then return false end
  return true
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
  if banner then styleBanner() end
end

function Consumables.HideBanner()
  noticeGen = noticeGen + 1
  previewActive = false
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
  b:Show()
  noticeGen = noticeGen + 1
  local gen = noticeGen
  if timed and type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    C_Timer.After(tonumber(QoL.Get("qol.consumableDuration", 5)) or 5, function()
      if noticeGen == gen and not previewActive and banner and not (RF.Mover and RF.Mover.IsUnlocked and RF.Mover.IsUnlocked()) then
        banner:Hide()
      end
    end)
  end
end

local function presentNotice(payload, allowTts)
  local text = Consumables.FormatNoticeText(payload.c, payload.n)
  showBannerNotice(payload.s, text, true)
  if allowTts and QoL.Get("qol.consumableTts", false) == true and RF.Audio and type(RF.Audio.Speak) == "function" then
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
  local sid, resolvedName = RF.SafeNumber(spellId), entry.label
  if type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
    local ok, name = pcall(C_Spell.GetSpellName, sid)
    if ok and not RF.IsSecret(name) and type(name) == "string" and name ~= "" then resolvedName = name end
  end
  local casterShort = (unit == "player") and QoL.ShortName(RF.GetPlayerNameRealm())
    or (type(UnitName) == "function" and QoL.ShortName(UnitName(unit)) or "")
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
    presentNotice(payload, true)
    return true
  end
  return false
end

function Consumables.HandleCommsDrop(payload, _, now)
  if not Consumables.ValidatePayload(payload) or not Consumables.IsTypeEnabled(payload.k) then return false end
  if Consumables.ShouldDedupe(RF.AddonKey(QoL.ShortName(payload.c)), payload.k, now) then return false end
  presentNotice(payload, true)
  return true
end

function Consumables.ShowTestNotice()
  return presentNotice({ k = "feast", s = TEST_SPELL_ID, n = "Feast of the Divine Day", c = "Room Forty" }, true)
end

function Consumables.ResetForTests()
  seenNotices, seenCount, noticeGen, previewActive = {}, 0, 0, false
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
    previewActive = true
    showBannerNotice(TEST_SPELL_ID, Consumables.FormatNoticeText("Room Forty", "Feast of the Divine Day"), false)
  end)
  RF.RegisterCallback("PREVIEW_EXITED", Consumables, function()
    if previewActive then Consumables.HideBanner() end
  end)
  RF.RegisterCallback("QOL_TEST_NOTICE", Consumables, function() Consumables.ShowTestNotice() end)
  RF.RegisterCallback("SETTING_CHANGED", Consumables, function(_, key)
    local k = tostring(key or "")
    if string.sub(k, 1, 4) == "qol." or string.sub(k, 1, 5) == "core." then Consumables.RefreshBanner() end
  end)
  RF.RegisterCallback("PROFILE_CHANGED", Consumables, function() Consumables.RefreshBanner() end)
end

return Consumables
