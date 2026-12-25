import { describe, expect, it } from 'vitest'
import { drinkLook, sceneColour } from './drink-look'
import { foodKind, foodPicture } from './food-picture'
import { DIETARY, EMPTY_APP, normaliseApp } from './app-doc'

const keys = (n: string, o: string[] = []) => drinkLook(n, o)!.layers.map(l => l.label)
describe('the cup shows the drink that was ordered', () => {
  it('oat makes it oat, a shot makes it darker, a syrup sits at the bottom', () => {
    expect(keys('Latte', ['Hot', 'Oat Milk'])).toEqual(['Espresso', 'Oat milk'])
    const one = drinkLook('Latte', [])!, two = drinkLook('Latte', ['Extra Shot'])!
    expect(two.layers.find(l => l.key === 'coffee')!.h).toBeGreaterThan(one.layers.find(l => l.key === 'coffee')!.h)
    expect(keys('Latte', ['Extra Shot', 'Vanilla Syrup'])).toEqual(['Vanilla syrup', 'Espresso, 2 shots', 'Milk'])
    expect(keys('Matcha Latte')).toEqual(['Matcha', 'Milk'])
    expect(keys('Hot Chocolate')).toEqual(['Chocolate', 'Milk'])
  })
  it('an iced drink stays iced though the shop left Temperature on Hot, and "Iced" ices a latte', () => {
    expect(drinkLook('Iced Latte', ['Hot'])!).toMatchObject({ ice: true, steam: false, foam: null })
    expect(drinkLook('Latte', ['Iced'])!.ice).toBe(true)
    expect(drinkLook('Latte', ['Hot'])!).toMatchObject({ ice: false, steam: true })
  })
  it('never overfills, and a bigger size is a bigger cup', () => {
    for (const n of ['Latte', 'Iced Mocha', 'Cappuccino', 'Piccolo', 'Dirty Chai', 'Long Black', 'Mango Smoothie', 'Earl Grey', 'Affogato'])
      for (const o of [[], ['Extra Shot', 'Vanilla Syrup', 'Caramel Syrup', 'Double shot']])
        expect(drinkLook(n, o)!.layers.reduce((t, l) => t + l.h, 0), n + o).toBeLessThanOrEqual(1)
    expect(drinkLook('Latte', [], 1)!.scale).toBeGreaterThan(drinkLook('Latte', [], 0)!.scale)
  })
  it('food that is named after a drink is not a drink', () => {
    for (const n of ['Mocha Muffin', 'Matcha Croissant', 'Coffee Beans 250g', 'Tea Towel', 'Beef Burger', 'Acai Bowl', 'Espresso Martini']) expect(drinkLook(n, []), n).toBeNull()
    expect(sceneColour(null)).toMatch(/^#[0-9a-f]{6}$/); expect(sceneColour(drinkLook('Latte', []))).toMatch(/^#[0-9a-f]{6}$/)
  })
})

const opt = (...n: string[]) => n.map(name => ({ id: name, name }))
describe('the food picture is the order', () => {
  const extras = opt('Tomato', 'Lettuce', 'Extra Cheese', 'Bacon', 'Avocado')
  const burger = { name: 'Beef Burger', description: 'Beef, cheese, salad, chips' }
  it('starts as what the shop says is in it, and adds what is tapped', () => {
    expect(foodPicture(burger, ['Burger Extras'], [], extras)!.layers.map(l => l.label)).toEqual(['Bun', 'Lettuce', 'Beef patty', 'Cheese', 'Tomato', 'Bun'])
    const p = foodPicture(burger, ['Burger Extras'], opt('Bacon', 'Extra Cheese'), extras)!
    expect(p.layers.map(l => l.label)).toEqual(['Bun', 'Lettuce', 'Beef patty', 'Cheese', 'Extra Cheese', 'Bacon', 'Tomato', 'Bun'])
    expect(new Set(p.layers.map(l => l.key)).size).toBe(p.layers.length)
  })
  it('does not draw a beef patty in a chicken burger', () => { expect(foodKind('Chicken Burger', ['Burger Extras'])).toBeNull(); expect(foodKind('Poke Bowl', [])).toBeNull() })
  it('what is switched off is gone from the picture', () => {
    const all = opt('Ham', 'Cheese', 'Tomato', 'Egg', 'Avocado')
    expect(foodPicture({ name: 'Toasted Sandwich' }, ['Build Your Toastie'], opt('Cheese'), all)!.layers.map(l => l.label)).toEqual(['Toast', 'Cheese', 'Toast'])
    const salad = opt('Chicken', 'Feta', 'Cucumber', 'Parmesan')
    expect(foodPicture({ name: 'Caesar Salad', description: 'Cos, parmesan, anchovy' }, ['Build Your Salad'], [], salad)!.layers.map(l => l.label)).toEqual(['Lettuce'])
  })
  it('draws nothing when none of the options has a cut-out', () => { expect(foodPicture(burger, ['Sauces'], [], opt('Chips on the side'))).toBeNull() })
})

describe('the owner\'s settings', () => {
  it('rubbish is "off", never "on"', () => {
    for (const x of [null, 7, [], { home: { on: true } }, { card: { on: true, rewards: ['x'] }, gifts: { on: 'yes' } }]) { const a = normaliseApp(x); expect([a.home.on, a.card.on, a.gifts.on]).toEqual([false, false, false]) }
    expect(normaliseApp({})).toEqual(EMPTY_APP)
  })
  it('a dietary claim cannot be written into the picture; it belongs in the allergen field', () => {
    const id = '11111111-1111-4111-8111-111111111111'
    expect(normaliseApp({ notes: { [id]: { Bun: 'Gluten free, baked daily', patty: 'Smashed to order' } } }).notes[id]).toEqual({ patty: 'Smashed to order' })
    expect(DIETARY.test('nut-free')).toBe(true)
    expect(normaliseApp({ home: { on: true, slides: [{ product_id: id, headline: 'Vegan heaven', line: 'x', colour: 'red' }] } }).home.slides[0]).toMatchObject({ headline: '', colour: '#7a3a1d' })
  })
})
