// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// The parts of Montra and Elysium that Twain talks to.

struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct ExactIn {
    PoolKey key;
    bool zeroForOne;
    uint128 amountIn;
    uint128 minAmountOut;
    address recipient;
    uint256 deadline;
}

struct ZapBuy {
    address composite;
    uint256 shares;
    PoolKey[][] routes;
    uint256[] maxSpend;
    address to;
    uint256 deadline;
}

interface IERC20 {
    function balanceOf(address who) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// A coin launched on Montra that pays its trading fees to whoever holds it.
interface ICoin is IERC20 {
    function poolId() external view returns (bytes32);
    function rewardAsset() external view returns (address);
    function claimRewards(address to) external returns (uint256);
}

/// Montra's launch hook. Only Montra's factory can add a pool to it, so it is the authority on what is a real coin.
interface ILaunchHook {
    function poolKey(bytes32 id) external view returns (PoolKey memory);
    function recipientOf(bytes32 id) external view returns (address);
}

interface ICompositeFactory {
    function isComposite(address composite) external view returns (bool);
}

interface IRouter {
    function swapExactIn(ExactIn calldata s) external payable returns (uint256);
}

interface IZap {
    function zapIn(ZapBuy calldata b) external payable returns (uint256[] memory spent);
}

library Send {
    error SendFailed();

    /// address(0) means HYPE, as it does in Montra's own contracts.
    function out(address asset, address to, uint256 amount) internal {
        if (amount == 0) return;
        if (asset == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert SendFailed();
        } else {
            check(asset, abi.encodeCall(IERC20.transfer, (to, amount)));
        }
    }

    function pull(address asset, address from, uint256 amount) internal {
        check(asset, abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
    }

    function held(address asset) internal view returns (uint256) {
        return asset == address(0) ? address(this).balance : IERC20(asset).balanceOf(address(this));
    }

    /// Some tokens return nothing instead of true.
    function check(address asset, bytes memory data) private {
        (bool ok, bytes memory back) = asset.call(data);
        if (!ok || asset.code.length == 0 || (back.length != 0 && !abi.decode(back, (bool)))) revert SendFailed();
    }
}

library Mul {
    error Overflow();

    /// x * y / d rounded down, with a 512-bit product. Remco Bloemen's method, as used in OpenZeppelin and Uniswap.
    function div(uint256 x, uint256 y, uint256 d) internal pure returns (uint256 z) {
        unchecked {
            uint256 lo = x * y;
            uint256 hi;
            assembly {
                let mm := mulmod(x, y, not(0))
                hi := sub(sub(mm, lo), lt(mm, lo))
            }
            if (hi == 0) return lo / d;
            if (d <= hi) revert Overflow();
            uint256 r = mulmod(x, y, d);
            assembly {
                hi := sub(hi, gt(r, lo))
                lo := sub(lo, r)
            }
            uint256 twos = d & (0 - d);
            assembly {
                d := div(d, twos)
                lo := div(lo, twos)
                twos := add(div(sub(0, twos), twos), 1)
            }
            lo |= hi * twos;
            uint256 inv = (3 * d) ^ 2;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            inv *= 2 - d * inv;
            z = lo * inv;
        }
    }
}
