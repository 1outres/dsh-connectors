export class Hub extends Service {
  #state = 0

  read(): number {
    return this.#state
  }
}
