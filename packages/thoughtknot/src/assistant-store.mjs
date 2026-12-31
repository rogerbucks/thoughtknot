// The store as an assistant uses it. The tools below it name many sources, such as an intake or a citation, so who asked
// for the change is said once here and not by each tool.
/** Whatever is saved or removed through this is logged as the assistant's. */
export function storeForAssistant(store) {
  const own = {
    save: (input) => store.save({ ...input, by: 'ai' }),
    delete: (zone, collection, id) => store.delete(zone, collection, id, { actorKind: 'ai' }),
  };
  // Not a stand-in for the store itself, because the one for outside assistants is frozen and can't be answered for.
  return new Proxy(own, {
    get(_own, key) {
      if (Object.hasOwn(own, key)) return own[key];
      const value = store[key];
      return typeof value === 'function' ? value.bind(store) : value;
    },
  });
}
