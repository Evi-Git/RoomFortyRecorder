-- [RoomForty_QoL] Auto-repair at a vendor who can repair (Wave 6.4b). Off by
-- default. One attempt per visit, plus one with your own money if a guild repair
-- visibly fails. The chat line waits for the outcome.

local RF = _G.RoomForty
local QoL = RF.QoL
local Repair = {}
QoL.Repair = Repair

local CONFIRM_SECONDS = 2.5 -- the server gets this long before it counts as failed
local ERROR_SECONDS = 1.0 -- or this long once the game has shown an error
local SETTLE_SECONDS = 0.3 -- lets your money update before saying who paid
local BALANCE_SECONDS = 1.0 -- how long the guild bank's balance may take to arrive

local OFF = {}
local IDLE = { MERCHANT_SHOW = true }
local VISIT = { MERCHANT_SHOW = true, MERCHANT_CLOSED = true }
local BALANCE = { MERCHANT_SHOW = true, MERCHANT_CLOSED = true, GUILDBANK_UPDATE_MONEY = true }
local LATE = { MERCHANT_SHOW = true, MERCHANT_CLOSED = true, UPDATE_INVENTORY_DURABILITY = true }
local BUSY = {
  MERCHANT_SHOW = true, MERCHANT_CLOSED = true, UPDATE_INVENTORY_DURABILITY = true, UI_ERROR_MESSAGE = true,
}

local frame, listening = nil, {}
local visited = false -- this vendor visit has had its one attempt (or skip)
local waiting = nil -- the id of a wait for the guild bank's balance
local pending = nil -- the repair waiting to be confirmed
local late = false -- it was given up on, but may still go through this visit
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

-- What to listen for now. A repair already sent is followed through even after
-- auto-repair is switched off.
local function relisten()
  if pending then
    listen(BUSY)
  elseif late then
    listen(LATE)
  elseif waiting then
    listen(BALANCE)
  elseif not Repair.IsOn() then
    visited = false
    listen(OFF)
  else
    listen(visited and VISIT or IDLE)
  end
end

local function finish(line)
  pending = nil
  relisten()
  RF.Print(line)
end

--- The wait ran out. A cost of 0 later in the visit still gets its line.
local function giveUp(line)
  late = true
  finish(line)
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
  relisten()
  RepairAllItems(useGuild)
  confirmAfter(CONFIRM_SECONDS)
end

local function paidLine()
  local done = "Repaired for " .. Repair.FormatMoney(pending.cost)
  local spent = math.max(0, pending.moneyAtSend - money())
  if pending.guildFailed then
    -- The guild repair may only have been late, and other addons sell junk at
    -- the same time: only money that is untouched, or down by exactly the cost,
    -- says who paid.
    if money() == pending.moneyAtSend then
      return done .. ", paid by the guild bank."
    elseif pending.moneyAtSend - money() == pending.cost then
      return done .. ", paid with your own money (the guild bank repair didn't go through)."
    end
    return done .. "."
  elseif pending.useGuild then
    -- The game makes up a short guild balance from your own money.
    if spent == 0 then
      return done .. ", paid by the guild bank."
    elseif spent < pending.cost then
      return done .. ": the guild bank paid " .. Repair.FormatMoney(pending.cost - spent)
        .. ", you paid " .. Repair.FormatMoney(spent) .. "."
    end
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
  elseif not cost or not pending.useGuild or not Repair.IsOn() then
    giveUp("Couldn't confirm the repair.")
  elseif money() < cost then
    giveUp("Couldn't repair: the guild bank repair didn't go through and you don't have "
      .. Repair.FormatMoney(cost) .. ".")
  else
    -- The guild repair visibly failed: try once with your own money.
    pending.guildFailed, pending.cost = true, cost
    send(false)
  end
end

local function wantsGuild()
  return QoL.Get("qol.repairGuildBank", false) == true
end

local function attempt(cost)
  local useGuild = wantsGuild() and Repair.GuildFunds() >= cost
  if not useGuild and money() < cost then
    relisten()
    RF.Print("Not enough money to repair: it costs " .. Repair.FormatMoney(cost) .. ".")
    return
  end
  pending = { cost = cost, note = (wantsGuild() and not useGuild) and " (the guild bank couldn't be used)" or nil }
  send(useGuild)
end

-- Right after login the guild bank's balance may still be on its way.
local function balanceShort(cost)
  return wantsGuild() and type(CanGuildBankRepair) == "function" and CanGuildBankRepair()
    and RF.SafeNumber(GetGuildBankMoney(), 0) < cost
end

--- The balance arrived, or its time is up: decide once with what there is.
local function resume(id)
  if waiting ~= id then
    return
  end
  waiting = nil
  local cost = repairCost()
  if cost and cost > 0 then
    attempt(cost)
  else
    relisten()
  end
end

local function onMerchantShow()
  if visited or not Repair.IsOn() then
    return
  end
  visited = true
  relisten()
  if IsShiftKeyDown() or not CanMerchantRepair() then
    return
  end
  local cost = repairCost()
  if not cost or cost <= 0 then
    return
  end
  if balanceShort(cost) then
    attempts = attempts + 1
    local id = attempts
    waiting = id
    relisten()
    C_Timer.After(BALANCE_SECONDS, function() resume(id) end)
    return
  end
  attempt(cost)
end

local function onMerchantClosed()
  visited, late, waiting = false, false, nil
  if pending and pending.settling then
    finish(paidLine())
  elseif pending then
    finish("The vendor closed before the repair could be confirmed.")
  else
    relisten()
  end
end

function Repair.OnEvent(event)
  if event == "MERCHANT_SHOW" then
    onMerchantShow()
  elseif event == "MERCHANT_CLOSED" then
    onMerchantClosed()
  elseif event == "GUILDBANK_UPDATE_MONEY" then
    if waiting then
      resume(waiting)
    end
  elseif event == "UPDATE_INVENTORY_DURABILITY" then
    if pending and not pending.settling and repairCost() == 0 then
      pending.settling = true
      -- A new number, so the longer wait running out can't cut this one short.
      attempts = attempts + 1
      pending.attempt = attempts
      confirmAfter(SETTLE_SECONDS)
    elseif late and repairCost() == 0 then
      late = false
      relisten()
      RF.Print("Your gear is repaired now: the repair went through.")
    end
  elseif event == "UI_ERROR_MESSAGE" then
    -- The error may be about something else, so it only shortens the wait, and
    -- only where giving up leads to another try with your own money.
    if pending and pending.useGuild and not pending.errored then
      pending.errored = true
      confirmAfter(ERROR_SECONDS)
    end
  end
end

function Repair.Refresh()
  if not Repair.IsOn() then
    waiting = nil -- nothing sent yet
  elseif not frame and RF.IsWoW then
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(_, event) Repair.OnEvent(event) end)
  end
  relisten()
end

QoL.WatchSettings(Repair, Repair.Refresh)

return Repair
