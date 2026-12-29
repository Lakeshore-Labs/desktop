import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useHttpDesktop } from './index.ts'
import * as storage from './storage/index.ts'
import { memoryStorage } from './test/memory-storage.ts'

afterEach(() => vi.restoreAllMocks())

test('the store follows the URL, saving what is pending and leaving the old storage when it changes', async () => {
  const first = memoryStorage(),
    second = memoryStorage(),
    notes = { id: 'notes', name: 'Notes', address: 'notes' }
  first.load = () => ({ skin: { wallpaper: 'ink' }, workspaces: [{ id: 'w', windows: [], home: [] }] })
  vi.spyOn(storage, 'httpStorage').mockImplementation(async (url) => (url === '/one' ? first : second))
  const { result, rerender, unmount } = renderHook(({ url, name }) => useHttpDesktop(url, [{ ...notes, name }]), {
    initialProps: { url: '/one', name: 'Notes' },
  })
  expect(result.current).toBeUndefined()
  await waitFor(() => expect(result.current).toBeDefined())
  const store = result.current!
  expect(store.getState().doc.skin.wallpaper).toBe('ink')
  expect(store.getState().listed).toEqual([notes])
  rerender({ url: '/one', name: 'Notepad' })
  expect(result.current).toBe(store)
  expect(store.getState().listed[0].name).toBe('Notepad')

  store.getState().setSkin({ wallpaper: 'ember' })
  rerender({ url: '/two', name: 'Notes' })
  expect(result.current).toBeUndefined()
  expect(first.saved).toEqual([store.getState().doc])
  expect(first.change).toBeUndefined()
  await waitFor(() => expect(result.current).toBeDefined())
  expect(result.current).not.toBe(store)
  expect(second.change).toBeDefined()
  unmount()
  expect(second.change).toBeUndefined()
})

test('a read that finishes after unmount leaves no listener', async () => {
  const pending = Promise.withResolvers<storage.DocumentStorage>(),
    late = memoryStorage()
  vi.spyOn(storage, 'httpStorage').mockReturnValue(pending.promise)
  const { unmount } = renderHook(() => useHttpDesktop('/session'))
  unmount()
  await act(async () => pending.resolve(late))
  expect(late.change).toBeUndefined()
})

test('a failed read throws on render', async () => {
  const pending = Promise.withResolvers<storage.DocumentStorage>(),
    error = new Error('unavailable')
  vi.spyOn(storage, 'httpStorage').mockReturnValue(pending.promise)
  renderHook(() => useHttpDesktop('/session'))
  await expect(async () => {
    await act(async () => pending.reject(error))
  }).rejects.toBe(error)
})
