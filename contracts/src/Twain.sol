// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ExactIn, ICoin, ICompositeFactory, IERC20, ILaunchHook, IRouter, Mul, PoolKey, Send} from "./Montra.sol";

/// Takes payouts, delivers basket shares. Payer.sol is the one the site uses; anyone can write another.
interface IFiller {
    function fill(address asset, uint256 amount, address basket, uint256 shares, bytes calldata data) external;
}

/// @title Twain
/// @notice Cuts a Montra coin in two: the coin stays yours, and its pay arrives as a composite you chose.
/// @dev No owner, no fee, no upgrade and no pause. Nothing here can move a depositor's coin except that depositor.
///
/// Words used below:
///   coin    a Montra launch that pays its holders
///   asset   what the coin pays in, such as HYPE or KNTQ (address(0) is HYPE)
///   basket  the Montra composite the depositor wants to be paid in
///   pot     one coin's depositors who picked the same basket
contract Twain {
    using Send for address;

    IRouter public constant POOLS = IRouter(0xc6E9a8E1a99023B67067B8A3605403b8d7B3A157);
    ILaunchHook public constant HOOK = ILaunchHook(0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC);
    ICompositeFactory public constant COMPOSITES = ICompositeFactory(0x8263E6DA770ee872c48A57E934Fc633f519205ab);

    uint256 internal constant Q = 1e36;
    /// After a payout the vault asks 5% more than the last price, then half as much with every four days that pass.
    uint256 internal constant HALF = 4 days;

    struct Coin {
        uint256 total; // deposited, across all baskets
        uint256 index; // payout earned per unit deposited, times Q
        address asset;
        bool known;
    }

    struct Pot {
        uint256 total;
        uint256 index; // the coin's index when this pot last caught up
        uint256 waiting; // payouts not yet turned into the basket
        uint256 rest; // the part of a unit that rounding left over, times Q, so depositors never add up to more than the pot
        uint256 paid; // basket shares earned per unit deposited, times Q
        uint256 round; // how many times this pot has been paid
    }

    struct Round {
        uint256 index; // the coin's index when the round closed
        uint256 rate; // basket shares per unit of payout, times Q
        uint256 paid; // Pot.paid after the round
    }

    struct Seat {
        uint256 amount;
        uint256 index;
        uint256 round;
        uint256 waiting;
        uint256 shares;
    }

    struct Price {
        uint256 last; // basket shares per unit of payout at the last fill, times Q. Zero means no shared payouts.
        uint64 filledAt;
        uint64 since; // when enough was waiting to be worth paying out
    }

    mapping(address coin => Coin) public coins;
    mapping(address coin => mapping(address basket => Pot)) public pots;
    mapping(address coin => mapping(address basket => mapping(uint256 => Round))) public rounds;
    mapping(address coin => mapping(address basket => mapping(address who => Seat))) public seats;
    mapping(address asset => mapping(address basket => Price)) public prices;
    /// A quarter of the opening price. The vault never asks for less, however long it waits. If the market really moves
    /// that far, shared payouts stop and everyone still has `take`.
    mapping(address asset => mapping(address basket => uint256)) public lowest;
    mapping(address asset => mapping(address basket => uint256)) public waiting;
    /// The least of an asset worth paying out at once.
    mapping(address asset => uint256) public least;

    uint256 private busy = 1;

    event Deposited(address indexed who, address indexed coin, address indexed basket, uint256 amount);
    event Withdrawn(address indexed who, address indexed coin, address indexed basket, uint256 amount, uint256 soldFor);
    event PaidOut(address indexed asset, address indexed basket, uint256 amount, uint256 shares, address by);
    event Collected(address indexed who, address indexed basket, uint256 shares);
    event Took(address indexed who, address indexed asset, uint256 amount, address indexed basket, uint256 shares);

    error Busy();
    error NotAMontraCoin();
    error NotAComposite();
    error Nothing();
    error WrongOrder();
    error MixedAssets();
    error NoSharedPrice();
    error TooSoon(uint256 waiting, uint256 least);
    error BelowAsk(uint256 rate, uint256 ask);
    error Short(uint256 got, uint256 wanted);
    error BadSetup();

    modifier lock() {
        if (busy != 1) revert Busy();
        busy = 2;
        _;
        busy = 1;
    }

    /// Opening prices for the baskets that get shared payouts, one row of `baskets` for each asset. They are only a
    /// starting point: after the first fill the vault prices itself. Any other composite works through `take`.
    constructor(address[] memory assets, uint256[] memory leasts, address[] memory baskets, uint256[] memory rates) {
        if (assets.length != leasts.length || rates.length != assets.length * baskets.length) revert BadSetup();
        for (uint256 i; i < assets.length; i++) {
            if (leasts[i] == 0) revert BadSetup();
            least[assets[i]] = leasts[i];
            for (uint256 j; j < baskets.length; j++) {
                if (!COMPOSITES.isComposite(baskets[j])) revert NotAComposite();
                uint256 rate = rates[i * baskets.length + j];
                prices[assets[i]][baskets[j]].last = rate;
                lowest[assets[i]][baskets[j]] = rate / 4;
            }
        }
    }

    /// Coins pay HYPE here, and fillers may hand some back.
    receive() external payable {}

    // ------------------------------------------------------------------ your coin

    /// Put a coin in and choose what its pay should become. Approve the coin first.
    function deposit(address coin, address basket, uint256 amount) external lock {
        Coin storage c = coins[coin];
        if (!c.known) _meet(coin, c);
        if (!COMPOSITES.isComposite(basket) || basket == c.asset) revert NotAComposite();
        // A failed claim must stop a deposit, or the newcomer would share in pay earned before they came.
        (Pot storage p, Seat storage s) = _seat(coin, c, basket, msg.sender, true);
        uint256 had = IERC20(coin).balanceOf(address(this));
        coin.pull(msg.sender, amount);
        amount = IERC20(coin).balanceOf(address(this)) - had;
        if (amount == 0) revert Nothing();
        s.amount += amount;
        p.total += amount;
        c.total += amount;
        emit Deposited(msg.sender, coin, basket, amount);
    }

    /// Take the coin back. No waiting and no fee. Pay already earned stays yours to collect.
    function withdraw(address coin, address basket, uint256 amount) external lock {
        _leave(coin, basket, amount);
        coin.out(msg.sender, amount);
        emit Withdrawn(msg.sender, coin, basket, amount, 0);
    }

    /// Sell straight out of the vault through the coin's own Montra pool, as one step.
    function sell(address coin, address basket, uint128 amount, uint128 minOut, uint256 deadline)
        external
        lock
        returns (uint256 got)
    {
        _leave(coin, basket, amount);
        PoolKey memory key = HOOK.poolKey(ICoin(coin).poolId());
        IERC20(coin).approve(address(POOLS), amount);
        got = POOLS.swapExactIn(ExactIn(key, key.currency0 == coin, amount, minOut, msg.sender, deadline));
        emit Withdrawn(msg.sender, coin, basket, amount, got);
    }

    // ------------------------------------------------------------------ its pay

    /// Basket shares already bought for you.
    function collect(address[] calldata list, address basket) external lock returns (uint256 shares) {
        for (uint256 i; i < list.length; i++) {
            (, Seat storage s) = _seat(list[i], coins[list[i]], basket, msg.sender, false);
            shares += s.shares;
            s.shares = 0;
        }
        basket.out(msg.sender, shares);
        emit Collected(msg.sender, basket, shares);
    }

    /// Your own waiting payouts now, without anyone else. With a filler they become the basket and `minShares` is your
    /// price. With address(0) you get the HYPE or KNTQ as it is.
    function take(address[] calldata list, address basket, uint256 minShares, address filler, bytes calldata data)
        external
        lock
        returns (uint256 amount, uint256 shares)
    {
        address asset = coins[list[0]].asset;
        for (uint256 i; i < list.length; i++) {
            Coin storage c = coins[list[i]];
            if (c.asset != asset) revert MixedAssets();
            (Pot storage p, Seat storage s) = _seat(list[i], c, basket, msg.sender, false);
            amount += s.waiting;
            p.waiting -= s.waiting;
            s.waiting = 0;
        }
        if (amount == 0) revert Nothing();
        uint256 left = waiting[asset][basket] - amount;
        waiting[asset][basket] = left;
        // Too little left to share out, so the price must not go on falling. Otherwise someone could start the clock with
        // their own payouts, take them, and wait for a bargain on everybody else's.
        if (left < least[asset]) prices[asset][basket].since = 0;
        if (filler == address(0)) {
            asset.out(msg.sender, amount);
        } else {
            shares = _fill(asset, amount, basket, minShares, filler, data);
            basket.out(msg.sender, shares);
        }
        emit Took(msg.sender, asset, amount, basket, shares);
    }

    /// Pay everybody in these pots at once. Anyone may call it: the filler gets the waiting payouts and has to deliver
    /// at least `shares` of the basket, which can't be fewer than `ask`. All coins must pay in the same asset and be
    /// listed in rising order, so none counts twice.
    function pay(address[] calldata list, address basket, uint256 shares, address filler, bytes calldata data)
        external
        lock
        returns (uint256 amount, uint256 got)
    {
        address asset = coins[list[0]].asset;
        Price storage price = prices[asset][basket];
        if (price.last == 0) revert NoSharedPrice();
        address before;
        for (uint256 i; i < list.length; i++) {
            Coin storage c = coins[list[i]];
            if (list[i] <= before) revert WrongOrder();
            if (!c.known) revert NotAMontraCoin();
            if (c.asset != asset) revert MixedAssets();
            before = list[i];
            _harvest(list[i], c, false);
            amount += _catchUp(c, pots[list[i]][basket], basket).waiting;
        }
        if (amount < least[asset]) revert TooSoon(amount, least[asset]);
        uint256 floor = ask(asset, basket);
        if (Mul.div(shares, Q, amount) < floor) revert BelowAsk(Mul.div(shares, Q, amount), floor);

        waiting[asset][basket] -= amount;
        got = _fill(asset, amount, basket, shares, filler, data);
        // One extra unit for each pot covers the fraction it is still holding, so shares can't be promised twice.
        uint256 rate = Mul.div(got, Q, amount + list.length);
        for (uint256 i; i < list.length; i++) {
            Pot storage p = pots[list[i]][basket];
            uint256 from = p.round == 0 ? 0 : rounds[list[i]][basket][p.round - 1].index;
            p.paid += Mul.div(p.index - from, rate, Q);
            rounds[list[i]][basket][p.round] = Round(p.index, rate, p.paid);
            p.round++;
            p.waiting = 0;
        }
        _reprice(price, rate);
        price.since = waiting[asset][basket] >= least[asset] ? uint64(block.timestamp) : 0;
        emit PaidOut(asset, basket, amount, got, msg.sender);
    }

    // ------------------------------------------------------------------ prices

    /// The fewest basket shares, per unit of payout and times Q, that `pay` accepts right now. The clock runs only
    /// while enough is waiting, so a quiet pot doesn't get cheaper.
    function ask(address asset, address basket) public view returns (uint256) {
        Price memory p = prices[asset][basket];
        uint256 start = Mul.div(p.last, 105, 100);
        if (p.since == 0) return start;
        uint256 gone = block.timestamp - p.since;
        uint256 low = lowest[asset][basket];
        if (gone / HALF > 255) return low;
        start >>= gone / HALF;
        start -= Mul.div(start, gone % HALF, 2 * HALF);
        return start < low ? low : start;
    }

    /// A fill can always lower the last price. It can raise it by a quarter at most, once an hour, so nobody can pay
    /// their own pot at a silly price to stall the others.
    function _reprice(Price storage p, uint256 rate) private {
        uint256 cap = block.timestamp < uint256(p.filledAt) + 1 hours ? p.last : p.last + p.last / 4;
        p.last = rate < cap ? rate : cap;
        if (p.last == 0) p.last = 1;
        p.filledAt = uint64(block.timestamp);
    }

    // ------------------------------------------------------------------ looking

    /// What someone has here, with payouts up to this second. Call it without sending a transaction to read it. Sending
    /// it is harmless, and starts the price clock when enough is waiting.
    function look(address who, address coin, address basket)
        external
        lock
        returns (uint256 amount, uint256 unpaid, uint256 shares, uint256 potWaiting)
    {
        (Pot storage p, Seat storage s) = _seat(coin, coins[coin], basket, who, false);
        return (s.amount, s.waiting, s.shares, p.waiting);
    }

    // ------------------------------------------------------------------ inside

    /// Montra's hook has to agree that this is one of its coins and that it pays its own holders.
    function _meet(address coin, Coin storage c) private {
        bytes32 id = ICoin(coin).poolId();
        PoolKey memory key = HOOK.poolKey(id);
        if (key.hooks != address(HOOK) || (key.currency0 != coin && key.currency1 != coin)) revert NotAMontraCoin();
        if (HOOK.recipientOf(id) != coin) revert NotAMontraCoin();
        c.asset = ICoin(coin).rewardAsset();
        c.known = true;
    }

    function _leave(address coin, address basket, uint256 amount) private {
        Coin storage c = coins[coin];
        // A coin whose claim is broken can still be taken out.
        (Pot storage p, Seat storage s) = _seat(coin, c, basket, msg.sender, false);
        s.amount -= amount;
        p.total -= amount;
        c.total -= amount;
    }

    function _harvest(address coin, Coin storage c, bool strict) private {
        if (c.total == 0) return;
        uint256 had = c.asset.held();
        try ICoin(coin).claimRewards(address(this)) returns (uint256) {}
        catch {
            if (strict) revert Nothing();
            return;
        }
        c.index += Mul.div(c.asset.held() - had, Q, c.total);
    }

    function _catchUp(Coin storage c, Pot storage p, address basket) private returns (Pot storage) {
        uint256 gain = c.index - p.index;
        if (gain == 0) return p;
        uint256 more = Mul.div(p.total, gain, Q);
        uint256 rest = p.rest + mulmod(p.total, gain, Q);
        if (rest >= Q) (more, rest) = (more + 1, rest - Q);
        p.rest = rest;
        p.index = c.index;
        if (more != 0) {
            p.waiting += more;
            uint256 all = waiting[c.asset][basket] += more;
            Price storage price = prices[c.asset][basket];
            if (price.since == 0 && price.last != 0 && all >= least[c.asset]) price.since = uint64(block.timestamp);
        }
        return p;
    }

    /// Bring one depositor up to date: shares for the rounds they sat through, then payouts since.
    function _seat(address coin, Coin storage c, address basket, address who, bool strict)
        private
        returns (Pot storage p, Seat storage s)
    {
        if (!c.known) revert NotAMontraCoin();
        _harvest(coin, c, strict);
        p = _catchUp(c, pots[coin][basket], basket);
        s = seats[coin][basket][who];
        if (s.round < p.round) {
            Round storage first = rounds[coin][basket][s.round];
            uint256 due = s.waiting + Mul.div(s.amount, first.index - s.index, Q);
            s.shares += Mul.div(due, first.rate, Q) + Mul.div(s.amount, p.paid - first.paid, Q);
            s.waiting = 0;
            s.index = rounds[coin][basket][p.round - 1].index;
            s.round = p.round;
        }
        s.waiting += Mul.div(s.amount, p.index - s.index, Q);
        s.index = p.index;
    }

    function _fill(address asset, uint256 amount, address basket, uint256 shares, address filler, bytes calldata data)
        private
        returns (uint256 got)
    {
        uint256 had = IERC20(basket).balanceOf(address(this));
        asset.out(filler, amount);
        IFiller(filler).fill(asset, amount, basket, shares, data);
        got = IERC20(basket).balanceOf(address(this)) - had;
        if (got < shares || got == 0) revert Short(got, shares);
    }
}
