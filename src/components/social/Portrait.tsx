import Image from "next/image";
export type Person = { id:string; handle:string|null; name:string|null; bio:string|null; avatar:{updatedAt:Date|string}|null };
export function Portrait({ person, large=false }: {person:Person;large?:boolean}) {
  const size = large ? 80 : 44;
  const name = person.name || person.handle || "Lecteur";
  return person.avatar
    ? <Image unoptimized alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" src={`/api/avatar/${encodeURIComponent(person.id)}?v=${new Date(person.avatar.updatedAt).getTime()}`} />
    : <span aria-hidden className={`inline-grid shrink-0 place-items-center rounded-full bg-accent/10 font-serif font-medium text-accent ${large ? "h-20 w-20 text-3xl":"h-11 w-11 text-lg"}`}>{Array.from(name)[0].toLocaleUpperCase("fr")}</span>;
}
