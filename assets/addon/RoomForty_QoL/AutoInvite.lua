-- [RoomForty_QoL] Whisper & Battle.net auto-invite, auto-accept, and officer auto-promote (Wave 6.4a).

local RF = _G.RoomForty
local QoL = RF.QoL
local AutoInvite = {}
QoL.AutoInvite = AutoInvite

local guildCache = {}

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

function AutoInvite.ParseNameSet(raw)
  local set = {}
  if RF.IsSecret(raw) or type(raw) ~= "string" then return set end
  for token in string.gmatch(raw, "[^,%s;]+") do
    local key = RF.AddonKey(token)
    if key ~= "" then set[key] = true end
    if not string.find(token, "-", 1, true) then
      local short = string.lower(QoL.ShortName(token))
      if short ~= "" then set[short] = true end
    end
  end
  return set
end

function AutoInvite.CanInvite(inGroup, inRaid, numMembers, isLeader, isAssist, autoConvert)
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

function AutoInvite.ShouldAcceptInvite(sender, isGuild, isBNet, inCombat, inGroup, inLfg)
  if RF.IsSecret(sender) or inCombat or inGroup or inLfg then return false end
  return (isGuild == true or isBNet == true)
end

function AutoInvite.ShouldPromote(nameRealm, guildRankIndex0, officerEnabled, rankThreshold1, alwaysPromoteRaw, raidRank)
  if raidRank ~= 0 or RF.IsSecret(nameRealm) or type(nameRealm) ~= "string" or nameRealm == "" then
    return false
  end
  local alwaysSet = AutoInvite.ParseNameSet(alwaysPromoteRaw)
  local key = RF.AddonKey(nameRealm)
  local short = string.lower(QoL.ShortName(nameRealm))
  if (key ~= "" and alwaysSet[key]) or (short ~= "" and alwaysSet[short]) then
    return true
  end
  if officerEnabled == true and type(guildRankIndex0) == "number" then
    return (guildRankIndex0 + 1) <= (tonumber(rankThreshold1) or 2)
  end
  return false
end

function AutoInvite.SetGuildCacheForTest(cache)
  guildCache = type(cache) == "table" and cache or {}
end

function AutoInvite.RefreshGuildCache()
  local nextCache = {}
  if type(GetNumGuildMembers) == "function" and type(GetGuildRosterInfo) == "function" then
    for i = 1, (tonumber(GetNumGuildMembers()) or 0) do
      local fullName, _, rankIndex = GetGuildRosterInfo(i)
      if not RF.IsSecret(fullName) and type(fullName) == "string" and fullName ~= ""
        and not RF.IsSecret(rankIndex) and type(rankIndex) == "number" then
        local key = RF.AddonKey(fullName)
        if key ~= "" then nextCache[key] = rankIndex end
        local short = string.lower(QoL.ShortName(fullName))
        if short ~= "" and nextCache[short] == nil then nextCache[short] = rankIndex end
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
  -- Only fall back to short name when no realm suffix was supplied (same-realm WoW events).
  if not string.find(nameRealm, "-", 1, true) then
    local short = string.lower(QoL.ShortName(nameRealm))
    if short ~= "" and guildCache[short] ~= nil then return guildCache[short] end
  end
  return nil
end

if RF.IsWoW then
  local function inCombat() return type(InCombatLockdown) == "function" and InCombatLockdown() == true end
  local function ensureGuildCache() if next(guildCache) == nil then AutoInvite.RefreshGuildCache() end end

  local function isBNetFriend(sender)
    if RF.IsSecret(sender) or type(sender) ~= "string" or sender == "" then return false end
    if type(C_BattleNet) ~= "table" or type(C_BattleNet.GetFriendAccountInfo) ~= "function" or type(BNGetNumFriends) ~= "function" then
      return false
    end
    local senderHasRealm = string.find(sender, "-", 1, true) ~= nil
    local senderKey, senderShort = RF.AddonKey(sender), string.lower(QoL.ShortName(sender))
    local wowProgram = BNET_CLIENT_WOW or "WoW"
    for i = 1, (tonumber(BNGetNumFriends()) or 0) do
      local info = C_BattleNet.GetFriendAccountInfo(i)
      local ga = info and info.gameAccountInfo
      if ga and not RF.IsSecret(ga.clientProgram) and ga.clientProgram == wowProgram
        and not RF.IsSecret(ga.characterName) and type(ga.characterName) == "string" and ga.characterName ~= "" then
        local realm = (not RF.IsSecret(ga.realmName) and type(ga.realmName) == "string") and ga.realmName or ""
        local full = realm ~= "" and (ga.characterName .. "-" .. realm) or ga.characterName
        if RF.AddonKey(full) == senderKey then
          return true
        end
        if (not senderHasRealm or realm == "") and string.lower(ga.characterName) == senderShort then
          return true
        end
      end
    end
    return false
  end

  local function tryConvertAndInvite(inviteFn, arg)
    local inGroup = type(IsInGroup) == "function" and IsInGroup() == true
    local inRaid = type(IsInRaid) == "function" and IsInRaid() == true
    local count = type(GetNumGroupMembers) == "function" and (tonumber(GetNumGroupMembers()) or 0) or 0
    local isLeader = type(UnitIsGroupLeader) == "function" and UnitIsGroupLeader("player") == true
    local isAssist = type(UnitIsGroupAssistant) == "function" and UnitIsGroupAssistant("player") == true
    local canInv, needsConvert = AutoInvite.CanInvite(
      inGroup, inRaid, count, isLeader, isAssist, QoL.Get("qol.autoConvertRaid", true)
    )
    if not canInv then return end
    if needsConvert and type(C_PartyInfo) == "table" and type(C_PartyInfo.ConvertToRaid) == "function" then
      C_PartyInfo.ConvertToRaid()
    end
    if type(inviteFn) == "function" then inviteFn(arg) end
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
    if QoL.Get("qol.inviteGuildOnly", true) then
      if RF.IsSecret(ga.characterName) or type(ga.characterName) ~= "string" or ga.characterName == "" then return end
      local realm = (not RF.IsSecret(ga.realmName) and type(ga.realmName) == "string") and ga.realmName or ""
      local target = realm ~= "" and (ga.characterName .. "-" .. realm) or ga.characterName
      ensureGuildCache()
      if AutoInvite.LookupGuildMember(target) == nil then return end
    end
    tryConvertAndInvite(BNInviteFriend, ga.gameAccountID)
  end

  local function handlePartyInviteRequest(sender)
    if not QoL.IsEnabled() or not QoL.Get("qol.autoAcceptGuildInvites", false) or RF.IsSecret(sender) then return end
    ensureGuildCache()
    local isGuild = AutoInvite.LookupGuildMember(sender) ~= nil
    local isBNet = not isGuild and isBNetFriend(sender)
    local inGroup = type(IsInGroup) == "function" and IsInGroup() == true
    local inLfg = type(IsInGroup) == "function" and LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) == true
    if not AutoInvite.ShouldAcceptInvite(sender, isGuild, isBNet, inCombat(), inGroup, inLfg) then return end
    if type(AcceptGroup) == "function" then AcceptGroup() end
    if type(StaticPopup_Hide) == "function" then
      StaticPopup_Hide("PARTY_INVITE")
      StaticPopup_Hide("PARTY_INVITE_XREALM")
    end
  end

  local function handleGroupRosterUpdate()
    if not QoL.IsEnabled() or inCombat() then return end
    if type(IsInRaid) ~= "function" or not IsInRaid() or type(UnitIsGroupLeader) ~= "function" or not UnitIsGroupLeader("player") then return end
    local officerEnabled = QoL.Get("qol.autoPromoteOfficers", false) == true
    local threshold = tonumber(QoL.Get("qol.officerRankIndex", 2)) or 2
    local alwaysRaw = QoL.Get("qol.alwaysPromote", "")
    if not officerEnabled and RF.Trim(tostring(alwaysRaw or "")) == "" then return end
    ensureGuildCache()
    for i = 1, (type(GetNumGroupMembers) == "function" and (tonumber(GetNumGroupMembers()) or 0) or 0) do
      local name, rank = GetRaidRosterInfo(i)
      if not RF.IsSecret(name) and type(name) == "string" and name ~= "" and not RF.IsSecret(rank) and rank == 0 then
        local guildRank0 = AutoInvite.LookupGuildMember(name)
        if AutoInvite.ShouldPromote(name, guildRank0, officerEnabled, threshold, alwaysRaw, rank) and type(PromoteToAssistant) == "function" then
          PromoteToAssistant(name)
        end
      end
    end
  end

  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("GUILD_ROSTER_UPDATE")
  frame:RegisterEvent("CHAT_MSG_WHISPER")
  frame:RegisterEvent("CHAT_MSG_BN_WHISPER")
  frame:RegisterEvent("PARTY_INVITE_REQUEST")
  frame:RegisterEvent("GROUP_ROSTER_UPDATE")
  frame:SetScript("OnEvent", function(_, event, ...)
    if event == "PLAYER_LOGIN" or event == "GUILD_ROSTER_UPDATE" then
      AutoInvite.RefreshGuildCache()
    elseif event == "CHAT_MSG_WHISPER" then
      handleWhisper(...)
    elseif event == "CHAT_MSG_BN_WHISPER" then
      local msg, _, _, _, _, _, _, _, _, _, _, _, bnetAccountID = ...
      handleBNetWhisper(msg, bnetAccountID)
    elseif event == "PARTY_INVITE_REQUEST" then
      handlePartyInviteRequest(...)
    elseif event == "GROUP_ROSTER_UPDATE" then
      handleGroupRosterUpdate()
    end
  end)
end

return AutoInvite
