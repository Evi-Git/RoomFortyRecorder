-- [RoomForty_QoL] Auto-repair at a vendor who can repair (Wave 6.4b). Off by
-- default. One attempt per visit, and the chat line waits for the outcome.

local RF = _G.RoomForty
local QoL = RF.QoL
local Repair = {}
QoL.Repair = Repair

local CONFIRM_SECONDS = 2.5 -- the server gets this long before it counts as failed
local ERROR_SECONDS = 1.0 -- or this long once the game has shown an error
local SETTLE_SECONDS = 0.3 -- lets your money update before saying who paid

local OFF = {}
local IDLE = { MERCHANT_SHOW = true }
local VISIT = { MERCHANT_SHOW = true, MERCHANT_CLOSED = true }
local BUSY = {
  MERCHANT_SHOW = true, MERCHANT_CLOSED = true, UPDATE_INVENTORY_DURABILITY = true, UI_ERROR_MESSAGE = true,
}

local frame, listening = nil, {}
local visited = false -- this vendor visit has had its one attempt (or skip)
local pending = nil -- the repair waiting to be confirmed
local attempts = 0
local confirm

Repair.listening = listening

function Repair.IsOn()
  return QoL.IsEnabled() and QoL.Get("qol.autoRepair", false) == true
end

function Repair.FormatMoney(copper)
  if type(GetMoneyString) == "function" then
    return GetMoneyString(copper)
  end
  return string.format("%dg %ds %dc", math.floor(copper / 10000), math.floor(copper / 100) % 100, copper % 100)
end

local function repairCost()
  return RF.SafeNumber((GetRepairAllCost()), nil)
end

local function money()
  return RF.SafeNumber(GetMoney(), 0)
end

--- What the guild bank can pay for you now; 0 when your rank may not use it.
function Repair.GuildFunds()
  if type(CanGuildBankRepair) ~= "function" or not CanGuildBankRepair() then
    return 0
  end
  local bank = RF.SafeNumber(GetGuildBankMoney(), 0)
  local limit = RF.SafeNumber(GetGuildBankWithdrawMoney(), 0)
  if limit == -1 then -- no withdrawal limit
    return bank
  end
  return math.min(limit, bank)
end

local function listen(want)
  if frame then
    QoL.Listen(frame, listening, want)
  end
end

local function finish(line)
  pending = nil
  listen(visited and VISIT or IDLE)
  RF.Print(line)
end

local function confirmAfter(seconds)
  local attempt = pending.attempt
  C_Timer.After(seconds, function() confirm(attempt) end)
end

local function send(useGuild)
  attempts = attempts + 1
  pending.attempt, pending.useGuild = attempts, useGuild
  pending.moneyAtSend = money()
  pending.settling, pending.errored = false, false
  listen(BUSY)
  RepairAllItems(useGuild)
  confirmAfter(CONFIRM_SECONDS)
end

local function paidLine()
  local done = "Repaired for " .. Repair.FormatMoney(pending.cost)
  local spent = math.max(0, pending.moneyAtSend - money())
  if pending.useGuild then
    -- The game makes up a short guild balance from your own money.
    if spent == 0 then
      return done .. ", paid by the guild bank."
    elseif spent < pending.cost then
      return done .. ": the guild bank paid " .. Repair.FormatMoney(pending.cost - spent)
        .. ", you paid " .. Repair.FormatMoney(spent) .. "."
    end
  elseif pending.guildFailed then
    if spent == 0 then -- the guild repair went through after all, only late
      return done .. ", paid by the guild bank."
    end
    return done .. ", paid with your own money (the guild bank repair didn't go through)."
  end
  return done .. ", paid with your own money" .. (pending.note or "") .. "."
end

confirm = function(attempt)
  if not pending or pending.attempt ~= attempt then
    return
  end
  local cost = repairCost()
  if cost == 0 then
    finish(paidLine())
  elseif not cost then
    finish("Couldn't confirm the repair.")
  elseif not pending.useGuild then
    finish("Couldn't repair your gear: the repair didn't go through.")
  elseif money() < cost then
    finish("Couldn't repair: the guild bank repair didn't go through and you don't have "
      .. Repair.FormatMoney(cost) .. ".")
  else
    -- The guild repair visibly failed: try once with your own money.
    pending.guildFailed, pending.cost = true, cost
    send(false)
  end
end

local function onMerchantShow()
  if visited or not Repair.IsOn() then
    return
  end
  visited = true
  listen(VISIT)
  if IsShiftKeyDown() or not CanMerchantRepair() then
    return
  end
  local cost = repairCost()
  if not cost or cost <= 0 then
    return
  end
  local wantsGuild = QoL.Get("qol.repairGuildBank", false) == true
  local useGuild = wantsGuild and Repair.GuildFunds() >= cost
  if not useGuild and money() < cost then
    RF.Print("Not enough money to repair: it costs " .. Repair.FormatMoney(cost) .. ".")
    return
  end
  pending = { cost = cost, note = (wantsGuild and not useGuild) and " (the guild bank couldn't be used)" or nil }
  send(useGuild)
end

function Repair.OnEvent(event)
  if event == "MERCHANT_SHOW" then
    onMerchantShow()
  elseif event == "MERCHANT_CLOSED" then
    visited = false
    if pending and pending.settling then
      finish(paidLine())
    elseif pending then
      finish("The vendor closed before the repair could be confirmed.")
    end
    listen(Repair.IsOn() and IDLE or OFF)
  elseif pending and event == "UPDATE_INVENTORY_DURABILITY" then
    if not pending.settling and repairCost() == 0 then
      pending.settling = true
      confirmAfter(SETTLE_SECONDS)
    end
  elseif pending and event == "UI_ERROR_MESSAGE" then
    -- The error may be about something else, so it only shortens the wait.
    if not pending.errored then
      pending.errored = true
      confirmAfter(ERROR_SECONDS)
    end
  end
end

function Repair.Refresh()
  if not Repair.IsOn() then
    pending, visited = nil, false
    listen(OFF)
    return
  end
  if not frame and RF.IsWoW then
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(_, event) Repair.OnEvent(event) end)
  end
  if not listening.MERCHANT_SHOW then
    listen(IDLE)
  end
end

QoL.WatchSettings(Repair, Repair.Refresh)

return Repair
