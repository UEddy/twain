// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "./Base.sol";
import {IFiller, Twain} from "../src/Twain.sol";
import {Payer} from "../src/Payer.sol";
import {ExactIn, ICoin, IERC20, PoolKey} from "../src/Montra.sol";

interface ILive is ICoin {
    function distribute() external returns (uint256);
    function pushRewards(address[] calldata holders) external returns (uint256, uint256);
}

/// Everything here runs against a copy of live Elysium: real coins, real pools, real composites.
contract ElysiumTest is Base {
    address constant ELON = 0x6b248CC3b33f9ca98bFe64FA2f46e18379c0CAA4;
    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;
    address constant EQTSLA = 0x7559191F12413d122493Fe43dE6d0B4544C6579F;
    address constant EQSPCX = 0x8264c91CedFE6CC078116083d5a3e198c16B1898;
    // Two coins that pay HYPE, in rising order, and one that pays KNTQ.
    address constant HYPEPE = 0x5dCFb191f0cDB853BAc3A6A4385e160E779e377F;
    address constant CHAMELEON = 0xd662D66eC991A3eae4EcBdA34327264c53d4cF38;
    address constant BLOB = 0x547A2a9C5AF6E4372EAD794e80EaF3F42dbBaaaC;

    Twain twain;
    Payer payer;
    address ann = address(0xA11);
    address bob = address(0xB0B);
    address cat = address(0xCA7);

    function setUp() public {
        vm.createSelectFork(vm.envOr("ELYSIUM_RPC", "https://rpc.elysium.kinetiq.xyz"));
        payer = new Payer();
        address[] memory assets = new address[](2);
        assets[1] = KNTQ;
        uint256[] memory leasts = new uint256[](2);
        (leasts[0], leasts[1]) = (1e12, 1e12);
        address[] memory baskets = new address[](1);
        baskets[0] = ELON;
        uint256[] memory rates = new uint256[](2);
        (rates[0], rates[1]) = (6e36, 1e33);
        twain = new Twain(assets, leasts, baskets, rates);
    }

    // The pool manager holds unsold supply, so it can stock any wallet for a test.
    function give(address coin, address who, uint256 amount) internal {
        (, bytes memory pm) = address(twain.POOLS()).staticcall(abi.encodeWithSignature("poolManager()"));
        vm.prank(abi.decode(pm, (address)));
        IERC20(coin).transfer(who, amount);
        vm.prank(who);
        IERC20(coin).approve(address(twain), type(uint256).max);
    }

    function put(address who, address coin, uint256 amount) internal {
        give(coin, who, amount);
        vm.prank(who);
        twain.deposit(coin, ELON, amount);
    }

    function hour(address coin) internal {
        try ILive(coin).distribute() {} catch {}
        vm.warp(vm.getBlockTimestamp() + 3700);
    }

    function key(address token) internal pure returns (PoolKey memory) {
        return PoolKey(address(0), token, 3000, 60, address(0));
    }

    function plan(address asset, address change) internal returns (bytes memory) {
        PoolKey[] memory toHype = new PoolKey[](asset == address(0) ? 0 : 1);
        if (asset != address(0)) toHype[0] = key(asset);
        PoolKey[][] memory routes = new PoolKey[][](2);
        (, bytes memory raw) = ELON.staticcall(abi.encodeWithSignature("assets()"));
        address[] memory held = abi.decode(raw, (address[]));
        uint256[] memory weights = new uint256[](2);
        for (uint256 i; i < 2; i++) {
            routes[i] = new PoolKey[](1);
            routes[i][0] = key(held[i]);
            weights[i] = 1;
        }
        return abi.encode(Payer.Plan(toHype, routes, weights, change, vm.getBlockTimestamp()));
    }

    function list(address a) internal pure returns (address[] memory l) {
        l = new address[](1);
        l[0] = a;
    }

    function list(address a, address b) internal pure returns (address[] memory l) {
        l = new address[](2);
        (l[0], l[1]) = (a, b);
    }

    /// A little under what the payout really buys.
    function fair(uint256 amount) internal pure returns (uint256) {
        return amount * 5;
    }

    function waitForAsk(address asset, uint256 rate) internal {
        twain.look(ann, HYPEPE, ELON);
        while (twain.ask(asset, ELON) > rate) vm.warp(vm.getBlockTimestamp() + 10 minutes);
    }

    // -------------------------------------------------------------- the point of it

    function test_one_call_pays_everyone_across_coins() public {
        put(ann, HYPEPE, 3e24);
        put(bob, HYPEPE, 1e24);
        put(cat, CHAMELEON, 2e24);
        hour(HYPEPE);
        hour(CHAMELEON);
        (, uint256 a,,) = twain.look(ann, HYPEPE, ELON);
        (, uint256 b,,) = twain.look(bob, HYPEPE, ELON);
        (, uint256 c,,) = twain.look(cat, CHAMELEON, ELON);
        yes(a > 0 && c > 0, "coins paid nothing");
        near(a, 3 * b, 1e3, "shared by size");
        waitForAsk(address(0), 5e36);
        (, a,,) = twain.look(ann, HYPEPE, ELON);
        (, b,,) = twain.look(bob, HYPEPE, ELON);
        (, c,,) = twain.look(cat, CHAMELEON, ELON);

        uint256 sum = a + b + c;
        bytes memory how = plan(address(0), address(this));
        (uint256 amount, uint256 got) = twain.pay(list(HYPEPE, CHAMELEON), ELON, fair(sum + 10), address(payer), how);
        near(amount, sum, 10, "all of it was paid");

        vm.prank(ann);
        uint256 sa = twain.collect(list(HYPEPE), ELON);
        vm.prank(bob);
        uint256 sb = twain.collect(list(HYPEPE), ELON);
        vm.prank(cat);
        uint256 sc = twain.collect(list(CHAMELEON), ELON);
        near(sa + sb + sc, got, 1e3, "every share handed out");
        near(sa * b, sb * a, sa * 1e4, "in proportion");
        eq(IERC20(ELON).balanceOf(ann), sa, "in ann's wallet");
        eq(address(payer).balance + IERC20(ELON).balanceOf(address(payer)), 0, "payer keeps nothing");

        vm.prank(ann);
        twain.withdraw(HYPEPE, ELON, 3e24);
        eq(IERC20(HYPEPE).balanceOf(ann), 3e24, "the whole coin back");
        // A composite share opens into the real tokens.
        vm.prank(ann);
        (bool ok,) = ELON.call(abi.encodeWithSignature("redeem(uint256,address,uint256,uint256[])", sa, ann, 0, new uint256[](2)));
        yes(ok && IERC20(EQTSLA).balanceOf(ann) > 0 && IERC20(EQSPCX).balanceOf(ann) > 0, "opens into stock tokens");
    }

    receive() external payable {}

    function test_take_your_own_as_the_basket_or_as_it_is() public {
        put(ann, HYPEPE, 3e24);
        put(bob, HYPEPE, 3e24);
        hour(HYPEPE);
        (, uint256 due,,) = twain.look(ann, HYPEPE, ELON);
        bytes memory how = plan(address(0), ann);
        vm.prank(ann);
        (uint256 amount, uint256 shares) = twain.take(list(HYPEPE), ELON, fair(due), address(payer), how);
        near(amount, due, 1, "her own only");
        eq(IERC20(ELON).balanceOf(ann), shares, "basket in her wallet");
        vm.prank(bob);
        (uint256 raw,) = twain.take(list(HYPEPE), ELON, 0, address(0), "");
        eq(bob.balance, raw, "bob took HYPE");
        near(raw, due, 1, "same size, same pay");
    }

    function test_a_coin_that_pays_KNTQ() public {
        put(ann, BLOB, 3e24);
        put(bob, BLOB, 1e24);
        hour(BLOB);
        (, uint256 due,,) = twain.look(ann, BLOB, ELON);
        yes(due > 0 && ICoin(BLOB).rewardAsset() == KNTQ, "BLOB paid no KNTQ");
        // Bob alone first, then what's left goes through the shared payout.
        bytes memory how = plan(KNTQ, bob);
        vm.prank(bob);
        (, uint256 mine) = twain.take(list(BLOB), ELON, due / 3 / 1000, address(payer), how);
        eq(IERC20(ELON).balanceOf(bob), mine, "bob has his basket");
        while (twain.ask(KNTQ, ELON) > 1e33) vm.warp(vm.getBlockTimestamp() + 10 minutes);
        (, due,,) = twain.look(ann, BLOB, ELON);
        (, uint256 got) = twain.pay(list(BLOB), ELON, due * 101 / 1e5, address(payer), plan(KNTQ, address(this)));
        vm.prank(ann);
        yes(twain.collect(list(BLOB), ELON) > got * 9 / 10, "ann has most of the round");
        eq(IERC20(KNTQ).balanceOf(address(payer)), 0, "payer keeps nothing");
    }

    function test_selling_from_the_vault_matches_a_wallet() public {
        put(ann, HYPEPE, 3e24);
        uint256 snap = 1e24;
        uint256 now_ = vm.getBlockTimestamp();
        vm.prank(ann);
        uint256 got = twain.sell(HYPEPE, ELON, uint128(snap), 0, now_);
        eq(ann.balance, got, "HYPE went to ann");
        (uint256 left,,,) = twain.look(ann, HYPEPE, ELON);
        eq(left, 2e24, "the rest stays in");
        vm.prank(ann);
        vm.expectRevert();
        twain.sell(HYPEPE, ELON, uint128(snap), type(uint128).max, now_);
    }

    // -------------------------------------------------------------- what must not work

    function test_only_montra_coins_and_composites() public {
        Liar liar = new Liar(HYPEPE);
        vm.expectRevert(Twain.NotAMontraCoin.selector);
        twain.deposit(address(liar), ELON, 1e18);
        give(HYPEPE, ann, 1e18);
        vm.prank(ann);
        vm.expectRevert(Twain.NotAComposite.selector);
        twain.deposit(HYPEPE, address(liar), 1e18);
    }

    function test_a_coin_cannot_be_listed_twice() public {
        put(ann, HYPEPE, 3e24);
        put(cat, CHAMELEON, 2e24);
        hour(HYPEPE);
        vm.expectRevert(Twain.WrongOrder.selector);
        twain.pay(list(HYPEPE, HYPEPE), ELON, 1e30, address(payer), "");
        vm.expectRevert(Twain.WrongOrder.selector);
        twain.pay(list(CHAMELEON, HYPEPE), ELON, 1e30, address(payer), "");
    }

    function test_a_low_price_is_refused() public {
        put(ann, HYPEPE, 3e24);
        hour(HYPEPE);
        waitForAsk(address(0), 5e36);
        Miser miser = new Miser();
        vm.expectPartialRevert(Twain.BelowAsk.selector);
        twain.pay(list(HYPEPE), ELON, 1, address(miser), "");
        // Promising enough and delivering none fails too.
        vm.expectPartialRevert(Twain.Short.selector);
        twain.pay(list(HYPEPE), ELON, 1e30, address(miser), "");
    }

    function test_no_way_back_in_while_paying() public {
        put(ann, HYPEPE, 3e24);
        hour(HYPEPE);
        waitForAsk(address(0), 5e36);
        Sneak sneak = new Sneak(twain, HYPEPE, ELON);
        vm.expectRevert(Twain.Busy.selector);
        twain.pay(list(HYPEPE), ELON, 1e30, address(sneak), "");
    }

    function test_the_newcomer_does_not_share_earlier_pay() public {
        put(ann, HYPEPE, 1e24);
        hour(HYPEPE);
        (, uint256 before,,) = twain.look(ann, HYPEPE, ELON);
        put(bob, HYPEPE, 9e24);
        (, uint256 hers,,) = twain.look(ann, HYPEPE, ELON);
        (, uint256 his,,) = twain.look(bob, HYPEPE, ELON);
        near(hers, before, 1, "ann keeps hers");
        eq(his, 0, "bob starts from nothing");
    }

    function test_pushed_payouts_skip_the_vault() public {
        put(ann, HYPEPE, 5e24);
        hour(HYPEPE);
        address[] memory who = list(address(twain));
        uint256 had = address(twain).balance;
        try ILive(HYPEPE).pushRewards(who) {} catch {}
        eq(address(twain).balance, had, "nothing arrives outside a claim");
    }

    function test_the_price_clock_waits_for_a_pot_worth_paying() public {
        uint256 start = twain.ask(address(0), ELON);
        vm.warp(vm.getBlockTimestamp() + 30 days);
        eq(twain.ask(address(0), ELON), start, "an empty pot doesn't get cheaper");
        put(ann, HYPEPE, 3e24);
        hour(HYPEPE);
        twain.look(ann, HYPEPE, ELON);
        vm.warp(vm.getBlockTimestamp() + 4 days);
        near(twain.ask(address(0), ELON), start / 2, start / 1e6, "half after four days");
    }
}

/// Points at a real pool and hopes nobody checks.
contract Liar {
    address immutable real;

    constructor(address r) {
        real = r;
    }

    function poolId() external view returns (bytes32) {
        return ICoin(real).poolId();
    }

    function rewardAsset() external pure returns (address) {
        return address(0);
    }
}

contract Miser is IFiller {
    receive() external payable {}
    function fill(address, uint256, address, uint256, bytes calldata) external {}
}

contract Sneak is IFiller {
    Twain immutable t;
    address immutable coin;
    address immutable basket;

    constructor(Twain t_, address c, address b) {
        (t, coin, basket) = (t_, c, b);
    }

    receive() external payable {}

    function fill(address, uint256, address, uint256, bytes calldata) external {
        address[] memory l = new address[](1);
        l[0] = coin;
        t.collect(l, basket);
    }
}
