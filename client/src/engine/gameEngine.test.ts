import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteProgramsOnceLinked } from './gameEngine';

afterEach(() => vi.useRealTimers());

describe('deleteProgramsOnceLinked', () => {
  const fake = (parallel: boolean) => {
    const state = { done: false, lost: false, deleted: [] as unknown[] };
    const gl = {
      getExtension: () => (parallel ? { COMPLETION_STATUS_KHR: 0x91b1 } : null),
      getProgramParameter: () => state.done,
      isContextLost: () => state.lost,
      deleteProgram: (p: unknown) => void state.deleted.push(p),
    } as unknown as WebGL2RenderingContext;
    deleteProgramsOnceLinked(gl);
    return { gl, state, program: {} as WebGLProgram };
  };

  it('waits for a program that is still compiling and deletes it once', () => {
    vi.useFakeTimers();
    const { gl, state, program } = fake(true);
    gl.deleteProgram(program);
    vi.advanceTimersByTime(200);
    expect(state.deleted).toEqual([]);
    state.done = true;
    vi.advanceTimersByTime(200);
    expect(state.deleted).toEqual([program]);
  });

  it('deletes at once what is compiled, and everything when the context is lost or cannot tell', () => {
    const ready = fake(true);
    ready.state.done = true;
    ready.gl.deleteProgram(ready.program);
    expect(ready.state.deleted).toHaveLength(1);
    const lost = fake(true);
    lost.state.lost = true;
    lost.gl.deleteProgram(lost.program);
    expect(lost.state.deleted).toHaveLength(1);
    const old = fake(false);
    old.gl.deleteProgram(old.program);
    expect(old.state.deleted).toHaveLength(1);
  });
});
