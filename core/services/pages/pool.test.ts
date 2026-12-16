import { expect, test } from "bun:test"
import { pool, semaphore } from "./pool"

test("the semaphore never runs more than its slots", async () => {
    const gate = semaphore(2)
    let active = 0
    let most = 0
    const done = await Promise.all(
        Array.from({ length: 8 }, (_, at) =>
            gate(async () => {
                active++
                most = Math.max(most, active)
                await Bun.sleep(2)
                active--
                return at
            }),
        ),
    )
    expect(most).toBe(2)
    expect(done.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
})

test("a slot released is the next waiter's, never a new caller's", async () => {
    const gate = semaphore(1)
    const order: string[] = []
    const first = gate(async () => {
        order.push("first")
        await Bun.sleep(5)
        order.push("first done")
    })
    const second = gate(async () => {
        order.push("second")
    })
    const third = gate(async () => {
        order.push("third")
    })
    await Promise.all([first, second, third])
    expect(order).toEqual(["first", "first done", "second", "third"])
})

test("the pool runs every item", async () => {
    const seen: number[] = []
    await pool([1, 2, 3, 4, 5], 2, async (item) => {
        await Bun.sleep(1)
        seen.push(item)
    })
    expect(seen.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5])
})
