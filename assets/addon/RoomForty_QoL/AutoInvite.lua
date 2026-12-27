-- [RoomForty_QoL] Whisper & Battle.net auto-invite, auto-accept, and officer auto-promote (Wave 6.4a).

local RF = _G.RoomForty
local QoL = RF.QoL
local AutoInvite = {}
QoL.AutoInvite = AutoInvite

local guildCache = {}
local promoteMemo, promoteMemoCount = {}, 0

local function getPlayerRealm()
  if type(GetNormalizedRealmName) == "function" then
    local r = GetNormalizedRealmName()
    if not RF.IsSecret(r) and type(r) == "string" and r ~= "" then
      return r
    end
  end
  if type(RF.GetPlayerNameRealm) == "function" then
    local nr = RF.GetPlayerNameRealm()
    if not RF.IsSecret(nr) and type(nr) == "string" then
      local r = string.match(nr, "^[^%-]+%-(.+)$")
      if r and r ~= "" then
        return r
      end
    end
  end
  return ""
end

function AutoInvite.ParseKeywords(raw)
  local out, seen = {}, {}
  if RF.IsSecret(raw) or type(raw) ~= "string" then return out end
  for token in string.gmatch(raw, "[^,%s;]+") do
    local kw = string.lower(token)
    if kw ~= "" and not seen[kw] then
      seen[kw] = true
      out[#out + 1] = kw
    end
  end
  return out
end

function AutoInvite.MatchesKeyword(msg, rawKeywords)
  if RF.IsSecret(msg) or type(msg) ~= "string" then return false end
  local clean = string.lower(RF.Trim(msg))
  if clean == "" then return false end
  local keywords = AutoInvite.ParseKeywords(rawKeywords)
  for i = 1, #keywords do
    if clean == keywords[i] then return true end
  end
  return false
end

-- One part of the list, between commas. Spaces also separate names, except that
-- after a single "-" they can belong to the realm ("Bob-Burning Legion"): in a
-- list with commas, or when one word (or "of ...") follows. A realm ending in a
-- digit (Area52) is already whole.
local function splitNames(part, listed)
  local words, dashed, first = {}, 0, nil
  for word in string.gmatch(part, "%S+") do
    words[#words + 1] = word
    if string.find(word, "-", 1, true) then
      dashed = dashed + 1
      first = first or #words
    end
  end
  if dashed == 1 and first < #words and not string.find(words[first], "%d$")
    and (listed or first == #words - 1 or words[first + 1] == "of") then
    words[first] = table.concat(words, " ", first)
    for i = #words, first + 1, -1 do words[i] = nil end
  end
  return words
end

function AutoInvite.ParseNameSet(raw)
  local set = {}
  if RF.IsSecret(raw) or type(raw) ~= "string" then return set end
  local listed = string.find(raw, "[,;]") ~= nil
  for part in string.gmatch(raw, "[^,;]+") do
    for _, token in ipairs(splitNames(part, listed)) do
      local key = RF.AddonKey(token)
      if key ~= "" then set[key] = true end
      if not string.find(token, "-", 1, true) then
        local short = string.lower(QoL.ShortName(token))
        if short ~= "" then set[short] = true end
      end
    end
  end
  return set
end

function AutoInvite.CanInvite(inGroup, inRaid, numMembers, isLeader, isAssist, autoConvert, inLfg)
  if inLfg == true then return false, false end
  local count = tonumber(numMembers) or 0
  if not inGroup then return true, false end
  if inRaid then return (isLeader == true or isAssist == true) and (count < 40), false end
  if isLeader ~= true then return false, false end
  if count >= 5 then
    local convert = (autoConvert == true)
    return convert, convert
  end
  return true, false
end

function AutoInvite.ShouldAcceptInvite(sender, isGuild, inCombat, inGroup, inLfg)
  if RF.IsSecret(sender) or inCombat or inGroup or inLfg then return false end
  return isGuild == true
end

function AutoInvite.ShouldPromote(nameRealm, guildRankIndex0, officerEnabled, rankThreshold1, alwaysPromoteRaw, raidRank)
  if raidRank ~= 0 or RF.IsSecret(nameRealm) or type(nameRealm) ~= "string" or nameRealm == "" then
    return false
  end
  local alwaysSet = AutoInvite.ParseNameSet(alwaysPromoteRaw)
  local key = RF.AddonKey(nameRealm)
  local short = string.lower(QoL.ShortName(nameRealm))
  local hasRealm = string.find(nameRealm, "-", 1, true) ~= nil
  if key ~= "" and alwaysSet[key] then
    return true
  end
  local myRealm = getPlayerRealm()
  if not hasRealm and myRealm ~= "" then
    local fullKey = RF.AddonKey(nameRealm, myRealm)
    if fullKey ~= "" and alwaysSet[fullKey] then
      return true
    end
  end
  if short ~= "" and alwaysSet[short] then
    if not hasRealm then
      return true
    end
    local unitRealm = string.match(nameRealm, "^[^%-]+%-(.+)$")
    if unitRealm and unitRealm ~= "" and myRealm ~= ""
      and RF.AddonKey("a", unitRealm) == RF.AddonKey("a", myRealm) then
      return true
    end
  end
  if officerEnabled == true and type(guildRankIndex0) == "number" then
    return (guildRankIndex0 + 1) <= (tonumber(rankThreshold1) or 2)
  end
  return false
end

function AutoInvite.ShouldThrottlePromote(nameRealm, now, ttl)
  local window, t = tonumber(ttl) or 2, tonumber(now) or RF.Now()
  local key = RF.AddonKey(nameRealm)
  if key == "" then return true end
  if promoteMemo[key] and (t - promoteMemo[key]) < window then
    return true
  end
  if promoteMemoCount > 64 then
    local kept, count = {}, 0
    for k, ts in pairs(promoteMemo) do
      if (t - ts) < window then
        kept[k] = ts
        count = count + 1
      end
    end
    promoteMemo = kept
    promoteMemoCount = count
  end
  if promoteMemo[key] == nil then
    promoteMemoCount = promoteMemoCount + 1
  end
  promoteMemo[key] = t
  return false
end

function AutoInvite.SetGuildCacheForTest(cache)
  guildCache = type(cache) == "table" and cache or {}
end

function AutoInvite.ResetForTests()
  guildCache = {}
  promoteMemo = {}
  promoteMemoCount = 0
end

function AutoInvite.RefreshGuildCache()
  local nextCache = {}
  if type(GetNumGuildMembers) == "function" and type(GetGuildRosterInfo) == "function" then
    -- Returns total, online, online + mobile: keep only the first, or tonumber()
    -- takes the second as its number base and errors.
    local total = GetNumGuildMembers()
    for i = 1, (tonumber(total) or 0) do
      local fullName, _, rankIndex = GetGuildRosterInfo(i)
      if not RF.IsSecret(fullName) and type(fullName) == "string" and fullName ~= ""
        and not RF.IsSecret(rankIndex) and type(rankIndex) == "number" then
        local key = RF.AddonKey(fullName)
        if key ~= "" then nextCache[key] = rankIndex end
      end
    end
  end
  guildCache = nextCache
  return guildCache
end

function AutoInvite.LookupGuildMember(nameRealm)
  if RF.IsSecret(nameRealm) or type(nameRealm) ~= "string" or nameRealm == "" then return nil end
  local key = RF.AddonKey(nameRealm)
  if key ~= "" and guildCache[key] ~= nil then return guildCache[key] end
  if not string.find(nameRealm, "-", 1, true) then
    local myRealm = getPlayerRealm()
    if myRealm ~= "" then
      local fullKey = RF.AddonKey(nameRealm, myRealm)
      if fullKey ~= "" and guildCache[fullKey] ~= nil then return guildCache[fullKey] end
    end
  end
  return nil
end

if RF.IsWoW then
  local function inCombat() return type(InCombatLockdown) == "function" and InCombatLockdown() == true end
  -- The roster changed while we could not read it.
  local guildDirty = false

  local function refreshGuild()
    guildDirty = inCombat()
    if not guildDirty then AutoInvite.RefreshGuildCache() end
  end

  local function ensureGuildCache() if next(guildCache) == nil then AutoInvite.RefreshGuildCache() end end

  local function lookupRaidGuildRank(unit, name)
    if type(GetGuildInfo) == "function" then
      local myGuild, _, _, myGuildRealm = GetGuildInfo("player")
      local uGuild, _, uRank0, uGuildRealm = GetGuildInfo(unit)
      if not RF.IsSecret(myGuild) and type(myGuild) == "string" and myGuild ~= ""
        and not RF.IsSecret(uGuild) and type(uGuild) == "string" and uGuild ~= "" then
        if uGuild == myGuild
          and not RF.IsSecret(uGuildRealm) and not RF.IsSecret(myGuildRealm) then
          local home = getPlayerRealm()
          local myR = (type(myGuildRealm) == "string" and myGuildRealm ~= "") and myGuildRealm or home
          local uR = (type(uGuildRealm) == "string" and uGuildRealm ~= "") and uGuildRealm or home
          if RF.AddonKey("a", uR) == RF.AddonKey("a", myR)
            and not RF.IsSecret(uRank0) and type(uRank0) == "number" then
            return uRank0
          end
        end
        return nil
      end
    end
    ensureGuildCache()
    return AutoInvite.LookupGuildMember(name)
  end

  -- Invites waiting for the party to become a raid; the conversion takes a round
  -- trip, and an invite sent before it still sees a full party.
  local CONVERT_WAIT = 5
  local waiting = {}
  local askedAt

  -- An invite that has waited CONVERT_WAIT goes out anyway while we still lead
  -- the party: Blizzard then asks the leader to convert.
  local function sendWaitingInvites()
    if #waiting == 0 or inCombat() then return end
    local now, inRaid = RF.Now(), type(IsInRaid) == "function" and IsInRaid() == true
    local leads = type(IsInGroup) == "function" and IsInGroup() == true
      and type(UnitIsGroupLeader) == "function" and UnitIsGroupLeader("player") == true
    local list, kept = waiting, {}
    waiting = kept
    for i = 1, #list do
      local w = list[i]
      local due = now - w.at >= CONVERT_WAIT
      if inRaid or (due and leads) then
        w.invite(w.arg)
      elseif not due then
        kept[#kept + 1] = w
      end
    end
  end

  local function inviteAfterConvert(inviteFn, arg)
    sendWaitingInvites()
    local now = RF.Now()
    for i = 1, #waiting do
      if waiting[i].arg == arg then return end
    end
    waiting[#waiting + 1] = { invite = inviteFn, arg = arg, at = now }
    if not askedAt or now - askedAt >= CONVERT_WAIT then
      askedAt = now
      C_PartyInfo.ConvertToRaid()
    end
    -- No roster event follows a conversion that doesn't happen.
    if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
      C_Timer.After(CONVERT_WAIT + 0.5, sendWaitingInvites)
    end
  end

  local function tryConvertAndInvite(inviteFn, arg)
    local inGroup = type(IsInGroup) == "function" and IsInGroup() == true
    local inRaid = type(IsInRaid) == "function" and IsInRaid() == true
    local inLfg = type(IsInGroup) == "function" and LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) == true
    local count = type(GetNumGroupMembers) == "function" and (tonumber(GetNumGroupMembers()) or 0) or 0
    local isLeader = type(UnitIsGroupLeader) == "function" and UnitIsGroupLeader("player") == true
    local isAssist = type(UnitIsGroupAssistant) == "function" and UnitIsGroupAssistant("player") == true
    local canInv, needsConvert = AutoInvite.CanInvite(
      inGroup, inRaid, count, isLeader, isAssist, QoL.Get("qol.autoConvertRaid", true), inLfg
    )
    if not canInv then return end
    if type(inviteFn) ~= "function" then return end
    if needsConvert and type(C_PartyInfo) == "table" and type(C_PartyInfo.ConvertToRaid) == "function" then
      inviteAfterConvert(inviteFn, arg)
      return
    end
    inviteFn(arg)
  end

  local function handleWhisper(msg, sender)
    if RF.IsSecret(msg) or RF.IsSecret(sender) or not QoL.IsEnabled()
      or not QoL.Get("qol.autoInviteEnabled", false) or inCombat() then return end
    if not AutoInvite.MatchesKeyword(msg, QoL.Get("qol.inviteKeywords", "inv")) then return end
    if QoL.Get("qol.inviteGuildOnly", true) then
      ensureGuildCache()
      if AutoInvite.LookupGuildMember(sender) == nil then return end
    end
    if type(C_PartyInfo) == "table" and type(C_PartyInfo.InviteUnit) == "function" then
      tryConvertAndInvite(C_PartyInfo.InviteUnit, sender)
    end
  end

  local function handleBNetWhisper(msg, bnetAccountID)
    if RF.IsSecret(msg) or RF.IsSecret(bnetAccountID) or not QoL.IsEnabled()
      or not QoL.Get("qol.autoInviteEnabled", false) or inCombat() then return end
    if not AutoInvite.MatchesKeyword(msg, QoL.Get("qol.inviteKeywords", "inv")) then return end
    if type(C_BattleNet) ~= "table" or type(C_BattleNet.GetAccountInfoByID) ~= "function" then return end
    local info = C_BattleNet.GetAccountInfoByID(bnetAccountID)
    local ga = info and info.gameAccountInfo
    if not ga or RF.IsSecret(ga.clientProgram) or ga.clientProgram ~= (BNET_CLIENT_WOW or "WoW")
      or RF.IsSecret(ga.gameAccountID) or not ga.gameAccountID then return end
    if RF.IsSecret(ga.wowProjectID) then return end
    if WOW_PROJECT_ID ~= nil and ga.wowProjectID ~= nil and ga.wowProjectID ~= WOW_PROJECT_ID then return end
    if QoL.Get("qol.inviteGuildOnly", true) then
      if RF.IsSecret(ga.characterName) or type(ga.characterName) ~= "string" or ga.characterName == "" then return end
      local realm = (not RF.IsSecret(ga.realmName) and type(ga.realmName) == "string") and ga.realmName or ""
      local target = realm ~= "" and (ga.characterName .. "-" .. realm) or ga.characterName
      ensureGuildCache()
      if AutoInvite.LookupGuildMember(target) == nil then return end
    end
    tryConvertAndInvite(BNInviteFriend, ga.gameAccountID)
  end

  -- Hiding Blizzard's invite popup before the group is joined declines the invite.
  local hideInvitePopup = false

  local function handlePartyInviteRequest(sender, _, _, _, _, _, inviterGUID)
    hideInvitePopup = false
    if not QoL.IsEnabled() or not QoL.Get("qol.autoAcceptGuildInvites", false) or RF.IsSecret(sender) then return end
    -- Never accepted in combat, so don't walk the guild roster for it.
    if inCombat() then return end
    local isGuild
    if not RF.IsSecret(inviterGUID) and type(inviterGUID) == "string" and inviterGUID ~= ""
      and type(IsGuildMember) == "function" then
      isGuild = (IsGuildMember(inviterGUID) == true)
    else
      ensureGuildCache()
      isGuild = (AutoInvite.LookupGuildMember(sender) ~= nil)
    end
    local inGroup = type(IsInGroup) == "function" and IsInGroup() == true
    local inLfg = type(IsInGroup) == "function" and LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) == true
    if not AutoInvite.ShouldAcceptInvite(sender, isGuild, inCombat(), inGroup, inLfg) then return end
    if type(AcceptGroup) == "function" then
      AcceptGroup()
      hideInvitePopup = true
    end
  end

  local function handleGroupRosterUpdate()
    if hideInvitePopup and type(IsInGroup) == "function" and IsInGroup() == true then
      hideInvitePopup = false
      if type(StaticPopup_Hide) == "function" then
        StaticPopup_Hide("PARTY_INVITE")
        StaticPopup_Hide("PARTY_INVITE_XREALM")
      end
    end
    if not QoL.IsEnabled() or inCombat() then return end
    if type(IsInRaid) ~= "function" or not IsInRaid() or type(UnitIsGroupLeader) ~= "function" or not UnitIsGroupLeader("player") then return end
    local officerEnabled = QoL.Get("qol.autoPromoteOfficers", false) == true
    local threshold = tonumber(QoL.Get("qol.officerRankIndex", 2)) or 2
    local alwaysRaw = QoL.Get("qol.alwaysPromote", "")
    if not officerEnabled and RF.Trim(tostring(alwaysRaw or "")) == "" then return end
    for i = 1, (type(GetNumGroupMembers) == "function" and (tonumber(GetNumGroupMembers()) or 0) or 0) do
      local name, rank = GetRaidRosterInfo(i)
      if not RF.IsSecret(name) and type(name) == "string" and name ~= "" and not RF.IsSecret(rank) and rank == 0 then
        local guildRank0 = lookupRaidGuildRank("raid" .. i, name)
        if AutoInvite.ShouldPromote(name, guildRank0, officerEnabled, threshold, alwaysRaw, rank)
          and not AutoInvite.ShouldThrottlePromote(name)
          and type(PromoteToAssistant) == "function" then
          PromoteToAssistant(name)
        end
      end
    end
  end

  local frame = CreateFrame("Frame")
  frame:SetScript("OnEvent", function(_, event, ...)
    if event == "GUILD_ROSTER_UPDATE" then
      refreshGuild()
    elseif event == "CHAT_MSG_WHISPER" then
      handleWhisper(...)
    elseif event == "CHAT_MSG_BN_WHISPER" then
      local msg, _, _, _, _, _, _, _, _, _, _, _, bnetAccountID = ...
      handleBNetWhisper(msg, bnetAccountID)
    elseif event == "PARTY_INVITE_REQUEST" then
      handlePartyInviteRequest(...)
    elseif event == "GROUP_ROSTER_UPDATE" then
      sendWaitingInvites()
      handleGroupRosterUpdate()
    elseif event == "PLAYER_REGEN_ENABLED" then
      -- What combat held back.
      if guildDirty then refreshGuild() end
      sendWaitingInvites()
      handleGroupRosterUpdate()
    end
  end)

  -- Nothing is heard while every feature here is off.
  local EVENTS = { "GUILD_ROSTER_UPDATE", "CHAT_MSG_WHISPER", "CHAT_MSG_BN_WHISPER", "PARTY_INVITE_REQUEST",
    "GROUP_ROSTER_UPDATE", "PLAYER_REGEN_ENABLED" }
  local listening = {}
  QoL.WatchSettings(AutoInvite, function()
    local inviting = QoL.Get("qol.autoInviteEnabled", false) == true
    local on = QoL.IsEnabled() and (inviting or QoL.Get("qol.autoAcceptGuildInvites", false) == true
      or QoL.Get("qol.autoPromoteOfficers", false) == true
      or RF.Trim(tostring(QoL.Get("qol.alwaysPromote", "") or "")) ~= "")
    if not (on and inviting) then
      for i = #waiting, 1, -1 do waiting[i] = nil end
    end
    local want = {}
    if on then
      for i = 1, #EVENTS do want[EVENTS[i]] = true end
    end
    local starting = on and not next(listening)
    QoL.Listen(frame, listening, want)
    if starting then refreshGuild() end
  end)
end

return AutoInvite
