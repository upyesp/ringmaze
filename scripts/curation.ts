import { generateMaze } from '../src/content/generator'
try {
  generateMaze('bramble', 'against-the-clock')
  console.log('OK')
} catch (e) {
  console.log('THREW:', (e as Error).message)
}
