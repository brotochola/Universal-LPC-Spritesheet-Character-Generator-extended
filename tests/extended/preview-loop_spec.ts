import { expect } from "chai";
import { describe, it, afterEach } from "mocha-globals";
import {
  nextPreviewCycleIndex,
  setPreviewAnimation,
} from "../../sources/canvas/preview-animation.ts";
import {
  setExtendedRender,
  type ExtendedRenderState,
} from "../../sources/extended/state.ts";
import type { ExtendedAction } from "../../sources/extended/format.ts";

/** A render whose atlas holds only `actions` (the preview reads nothing else here). */
function renderWith(
  actions: Record<string, ExtendedAction>,
): ExtendedRenderState {
  return {
    region: { atlas: { actions } },
  } as unknown as ExtendedRenderState;
}

function action(loop: boolean, loopFrom?: number): ExtendedAction {
  const frames = [100, 50, 30].map((t) => ({ t, layers: [] }));
  return {
    label: "Wave",
    loop,
    ...(loopFrom === undefined ? {} : { loopFrom }),
    directions: { up: frames, left: frames, down: frames, right: frames },
  };
}

describe("preview: extended loops", () => {
  afterEach(() => {
    setExtendedRender(null);
    setPreviewAnimation("walk");
  });

  it("loops back to loopFrom, so the way into the pose plays once", () => {
    setExtendedRender(renderWith({ wave: action(true, 1) }));
    expect(setPreviewAnimation("wave")).to.deep.equal([0, 1, 2]);
    expect([0, 1, 2].map(nextPreviewCycleIndex)).to.deep.equal([1, 2, 1]);
  });

  it("loops back to the first frame without loopFrom, or when not looping", () => {
    setExtendedRender(
      renderWith({ wave: action(true), fall: action(false, 2) }),
    );
    setPreviewAnimation("wave");
    expect(nextPreviewCycleIndex(2)).to.equal(0);
    setPreviewAnimation("fall");
    expect(nextPreviewCycleIndex(2)).to.equal(0);
  });

  it("clamps a loopFrom past the last frame", () => {
    setExtendedRender(renderWith({ wave: action(true, 9) }));
    setPreviewAnimation("wave");
    expect(nextPreviewCycleIndex(2)).to.equal(2);
  });

  it("starts LPC animations again from their first cycle frame", () => {
    setExtendedRender(renderWith({ wave: action(true, 1) }));
    setPreviewAnimation("wave");
    const frames = setPreviewAnimation("walk");
    expect(nextPreviewCycleIndex(frames.length - 1)).to.equal(0);
  });
});
