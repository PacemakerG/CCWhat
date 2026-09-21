import { diffArrays } from 'diff';
export type DiffLine = {status:'added'|'removed'|'unchanged'; text:string; oldLine?:number; newLine?:number};
export function lineDiff(before: string, after: string): DiffLine[] {
  const lines = (text:string) => text === '' ? [] : text.split('\n');
  let oldLine=0, newLine=0;
  return diffArrays(lines(before), lines(after)).flatMap(part => part.value.map(text => {
    const status = part.added ? 'added' : part.removed ? 'removed' : 'unchanged';
    return {status, text, oldLine:part.added ? undefined : ++oldLine, newLine:part.removed ? undefined : ++newLine} as DiffLine;
  }));
}
