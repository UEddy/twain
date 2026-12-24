// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ExactIn, IERC20, IRouter, IZap, PoolKey, Send, ZapBuy} from "./Montra.sol";
import {IFiller} from "./Twain.sol";

/// @title Payer
/// @notice Turns payouts into a composite through Montra's own zap. It holds nothing between calls and has no owner.
contract Payer is IFiller {
    using Send for address;

    IZap public constant ZAP = IZap(0x8D92c4691A737840C7555Fc00FbbB84df5190490);
    IRouter public constant POOLS = IRouter(0xc6E9a8E1a99023B67067B8A3605403b8d7B3A157);

    struct Plan {
        PoolKey[] toHype; // pools that take the payout to HYPE, in the order used. Empty when it is HYPE already.
        PoolKey[][] routes; // how the zap buys each token in the basket
        uint256[] weights; // how to share the HYPE between those buys
        address change; // who gets what is left over
        uint256 deadline;
    }

    receive() external payable {}

    function fill(address asset, uint256 amount, address basket, uint256 shares, bytes calldata data) external {
        Plan memory plan = abi.decode(data, (Plan));
        for (uint256 i; i < plan.toHype.length; i++) {
            PoolKey memory k = plan.toHype[i];
            bool zeroForOne = k.currency0 == asset;
            IERC20(asset).approve(address(POOLS), amount);
            amount = POOLS.swapExactIn(ExactIn(k, zeroForOne, uint128(amount), 0, address(this), plan.deadline));
            asset = zeroForOne ? k.currency1 : k.currency0;
        }
        uint256 all;
        for (uint256 i; i < plan.weights.length; i++) all += plan.weights[i];
        for (uint256 i; i < plan.weights.length; i++) plan.weights[i] = amount * plan.weights[i] / all;
        ZAP.zapIn{value: amount}(ZapBuy(basket, shares, plan.routes, plan.weights, address(this), plan.deadline));
        // The caller's `shares` is the price limit: fewer would not have satisfied the zap or Twain.
        basket.out(msg.sender, IERC20(basket).balanceOf(address(this)));
        address(0).out(plan.change, address(this).balance);
    }
}
