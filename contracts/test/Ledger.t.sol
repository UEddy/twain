// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Base} from "./Base.sol";
import {IFiller, Twain} from "../src/Twain.sol";
import {ExactIn, IERC20, PoolKey} from "../src/Montra.sol";

contract Token is IERC20 {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 n) external {
        balanceOf[to] += n;
    }

    function transfer(address to, uint256 n) external returns (bool) {
        balanceOf[msg.sender] -= n;
        balanceOf[to] += n;
        return true;
    }

    function transferFrom(address from, address to, uint256 n) external returns (bool) {
        balanceOf[from] -= n;
        balanceOf[to] += n;
        return true;
    }

    function approve(address, uint256) external pure returns (bool) {
        return true;
    }
}

contract Coin is Token {
    bool public broken;

    receive() external payable {}

    function setBroken(bool b) external {
        broken = b;
    }

    function poolId() external view returns (bytes32) {
        return bytes32(uint256(uint160(address(this))));
    }

    function rewardAsset() external pure returns (address) {
        return address(0);
    }

    function claimRewards(address to) external returns (uint256 n) {
        require(!broken, "broken");
        n = address(this).balance;
        (bool ok,) = to.call{value: n}("");
        require(ok);
    }
}

contract Hook {
    function poolKey(bytes32 id) external view returns (PoolKey memory) {
        return PoolKey(address(0), address(uint160(uint256(id))), 0, 0, address(this));
    }

    function recipientOf(bytes32 id) external pure returns (address) {
        return address(uint160(uint256(id)));
    }
}

contract Factory {
    function isComposite(address) external pure returns (bool) {
        return true;
    }
}

contract Till is IFiller {
    uint256 public give;

    receive() external payable {}

    function set(uint256 n) external {
        give = n;
    }

    function fill(address, uint256, address basket, uint256, bytes calldata) external {
        Token(basket).mint(msg.sender, give);
    }
}

/// Random deposits, payouts, rounds and exits, checked against a plain ledger kept here.
contract LedgerTest is Base {
    Twain t;
    Till till;
    Coin[2] coin;
    Token basket;
    address[3] who = [address(0xA11), address(0xB0B), address(0xCA7)];
    uint256[3][2] held; // coin, person
    uint256[3][2] owed; // HYPE waiting, times 1e18
    uint256[3] due; // shares, times 1e18

    function setUp() public {
        t = new Twain(new address[](0), new uint256[](0), new address[](0), new uint256[](0));
        vm.etch(address(t.HOOK()), address(new Hook()).code);
        vm.etch(address(t.COMPOSITES()), address(new Factory()).code);
        basket = new Token();
        (Coin a, Coin b) = (new Coin(), new Coin());
        (coin[0], coin[1]) = address(a) < address(b) ? (a, b) : (b, a);
        till = new Till();
        address[] memory baskets = new address[](1);
        baskets[0] = address(basket);
        uint256[] memory leasts = new uint256[](1);
        leasts[0] = 1e15;
        uint256[] memory rates = new uint256[](1);
        rates[0] = 1e30;
        t = new Twain(new address[](1), leasts, baskets, rates);
        vm.deal(address(this), 1e30);
        vm.warp(1_800_000_000);
    }

    function both() internal view returns (address[] memory l) {
        l = new address[](2);
        (l[0], l[1]) = (address(coin[0]), address(coin[1]));
    }

    function sum(uint256 c) internal view returns (uint256) {
        return held[c][0] + held[c][1] + held[c][2];
    }

    /// Start the clock with a big pot, take it straight back out, and wait: the price must not fall on an empty pot.
    function test_the_clock_stops_when_the_pot_is_taken() public {
        _bigPot(who[0]);
        uint256 before = t.ask(address(0), address(basket));
        vm.prank(who[0]);
        t.take(_first(), address(basket), 0, address(0), "");
        eq(t.waiting(address(0), address(basket)), 0, "the pot is empty");
        vm.warp(1_800_000_000 + 7 days);
        eq(t.ask(address(0), address(basket)), before, "the price hasn't moved");
    }

    /// However long a pot is ignored, and however often one is paid at the bottom, the vault won't go below a quarter.
    function test_the_price_has_a_floor() public {
        for (uint256 i = 1; i < 5; i++) {
            _bigPot(who[0]);
            vm.warp(1_800_000_000 + i * 2000 days);
            uint256 low = t.ask(address(0), address(basket));
            eq(low, 25e28, "a quarter of the opening price");
            uint256 pot = t.waiting(address(0), address(basket));
            till.set(pot * 24e28 / 1e36);
            vm.expectPartialRevert(Twain.BelowAsk.selector);
            t.pay(_first(), address(basket), pot * 24e28 / 1e36, address(till), "");
            till.set(pot * 26e28 / 1e36);
            t.pay(_first(), address(basket), pot * 26e28 / 1e36, address(till), "");
        }
    }

    function _bigPot(address by) internal {
        coin[0].mint(by, 1e24);
        vm.prank(by);
        t.deposit(address(coin[0]), address(basket), 1e24);
        vm.deal(address(coin[0]), 1e6 ether);
        t.look(by, address(coin[0]), address(basket));
    }

    function _first() internal view returns (address[] memory one) {
        one = new address[](1);
        one[0] = address(coin[0]);
    }

    function testFuzz_ledger(uint256 seed) public {
        uint256 slack = 1;
        for (uint256 c; c < 2; c++) {
            coin[c].mint(who[c], 1e24);
            vm.prank(who[c]);
            t.deposit(address(coin[c]), address(basket), 1e24);
            held[c][c] = 1e24;
        }
        for (uint256 i; i < 40; i++) {
            seed = uint256(keccak256(abi.encode(seed)));
            uint256 c = (seed >> 8) % 2;
            uint256 p = (seed >> 16) % 3;
            uint256 n = 1 + (seed >> 32) % 1e27;
            uint256 act = seed % 6;
            if (act == 0) {
                coin[c].mint(who[p], n);
                vm.prank(who[p]);
                t.deposit(address(coin[c]), address(basket), n);
                held[c][p] += n;
            } else if (act == 1 && held[c][p] != 0) {
                n = 1 + n % held[c][p];
                vm.prank(who[p]);
                t.withdraw(address(coin[c]), address(basket), n);
                held[c][p] -= n;
            } else if (act == 2 && sum(c) != 0) {
                n = n % 1e22;
                (bool ok,) = address(coin[c]).call{value: n}("");
                yes(ok, "pay in");
                for (uint256 k; k < 3; k++) owed[c][k] += n * held[c][k] * 1e10 / sum(c) * 1e8;
                t.look(who[p], address(coin[c]), address(basket));
            } else if (act == 3) {
                uint256 all = t.waiting(address(0), address(basket));
                if (all < 1e15) continue;
                uint256 shares = all / 3 + n % 1e20 + 1;
                till.set(shares);
                t.pay(both(), address(basket), shares, address(till), "");
                for (uint256 k; k < 3; k++) {
                    due[k] += (owed[0][k] + owed[1][k]) / 1e9 * shares / all * 1e9;
                    (owed[0][k], owed[1][k]) = (0, 0);
                }
            } else if (act == 4) {
                vm.prank(who[p]);
                t.collect(both(), address(basket));
            } else if (act == 5 && owed[0][p] + owed[1][p] > 1e19) {
                uint256 had = who[p].balance;
                vm.prank(who[p]);
                t.take(both(), address(basket), 0, address(0), "");
                near(who[p].balance - had, (owed[0][p] + owed[1][p]) / 1e18, 200, "took what was owed");
                (owed[0][p], owed[1][p]) = (0, 0);
            }
            slack += 100;
        }
        uint256 out;
        for (uint256 k; k < 3; k++) {
            vm.prank(who[k]);
            t.collect(both(), address(basket));
            near(basket.balanceOf(who[k]), due[k] / 1e18, slack + due[k] / 1e30, "shares match the ledger");
            out += basket.balanceOf(who[k]);
            for (uint256 c; c < 2; c++) {
                if (held[c][k] == 0) continue;
                vm.prank(who[k]);
                t.withdraw(address(coin[c]), address(basket), held[c][k]);
                held[c][k] = 0;
            }
            uint256 owes = (owed[0][k] + owed[1][k]) / 1e18;
            if (owes > 100) {
                uint256 had = who[k].balance;
                vm.prank(who[k]);
                t.take(both(), address(basket), 0, address(0), "");
                near(who[k].balance - had, owes, 200, "last HYPE");
            }
        }
        yes(basket.balanceOf(address(t)) < 1e6, "nothing left behind");
        eq(coin[0].balanceOf(address(t)) + coin[1].balanceOf(address(t)), 0, "all coins out");
        yes(address(t).balance < 1e6, "no HYPE left behind");
    }

    function test_a_broken_coin_never_traps_anyone() public {
        coin[0].mint(who[0], 100);
        vm.prank(who[0]);
        t.deposit(address(coin[0]), address(basket), 100);
        coin[0].setBroken(true);
        coin[0].mint(who[1], 100);
        vm.expectRevert(Twain.Nothing.selector);
        vm.prank(who[1]);
        t.deposit(address(coin[0]), address(basket), 100);
        vm.prank(who[0]);
        t.withdraw(address(coin[0]), address(basket), 100);
        eq(coin[0].balanceOf(who[0]), 100, "out");
        vm.expectRevert();
        vm.prank(who[0]);
        t.withdraw(address(coin[0]), address(basket), 1);
    }

    function test_a_dust_deposit_with_a_huge_payout_cannot_block_the_pot() public {
        coin[0].mint(who[0], 1);
        vm.prank(who[0]);
        t.deposit(address(coin[0]), address(basket), 1);
        (bool ok,) = address(coin[0]).call{value: 1e25}("");
        yes(ok, "pay in");
        coin[0].mint(who[1], 1e27);
        vm.prank(who[1]);
        t.deposit(address(coin[0]), address(basket), 1e27);
        (ok,) = address(coin[0]).call{value: 1e18}("");
        till.set(1e25);
        t.pay(both1(), address(basket), 1e25, address(till), "");
        vm.prank(who[1]);
        near(t.collect(both1(), address(basket)), 1e18, 1e12, "his part of the round");
        vm.prank(who[1]);
        t.withdraw(address(coin[0]), address(basket), 1e27);
    }

    function both1() internal view returns (address[] memory l) {
        l = new address[](1);
        l[0] = address(coin[0]);
    }

    function test_nobody_can_stall_the_pot_with_a_silly_price() public {
        uint256 start = t.ask(address(0), address(basket));
        for (uint256 i; i < 5; i++) {
            coin[0].mint(who[0], 1e18);
            vm.prank(who[0]);
            t.deposit(address(coin[0]), address(basket), 1e18);
            (bool ok,) = address(coin[0]).call{value: 1e18}("");
            yes(ok, "pay in");
            till.set(1e30);
            t.pay(both1(), address(basket), 1e30, address(till), "");
        }
        near(t.ask(address(0), address(basket)), start * 5 / 4, start / 1e6, "up by a quarter at most");
    }
}
