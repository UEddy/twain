// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface Vm {
    function createSelectFork(string calldata url) external returns (uint256);
    function envOr(string calldata name, string calldata otherwise) external returns (string memory);
    function prank(address who) external;
    function startPrank(address who) external;
    function stopPrank() external;
    function deal(address who, uint256 amount) external;
    function warp(uint256 to) external;
    function etch(address at, bytes calldata code) external;
    function expectRevert() external;
    function expectRevert(bytes4 what) external;
    function expectPartialRevert(bytes4 what) external;
    function getBlockTimestamp() external returns (uint256);
    function assume(bool ok) external;
}

/// Just enough of a test library to need no dependency.
contract Base {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    event log_named_uint(string name, uint256 value);

    function eq(uint256 a, uint256 b, string memory why) internal {
        if (a != b) {
            emitTwo(a, b);
            revert(why);
        }
    }

    function near(uint256 a, uint256 b, uint256 slack, string memory why) internal {
        if ((a > b ? a - b : b - a) > slack) {
            emitTwo(a, b);
            revert(why);
        }
    }

    function yes(bool ok, string memory why) internal pure {
        require(ok, why);
    }

    function emitTwo(uint256 a, uint256 b) private {
        emit log_named_uint("got ", a);
        emit log_named_uint("want", b);
    }
}
