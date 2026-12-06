import {describe,it,expect} from "vitest";
import {fromGoodreadsText,parseSpoilers,redactSpoilers,toggleSpoiler,toGoodreadsText} from "./spoilers";
import {reviewToText} from "./goodreadsCsv";
import {planReviewText} from "./goodreadsMerge";
describe("passages masqués",()=>{
  it("conserve un marqueur incomplet, les échappements et les retours à la ligne",()=>{
    expect(redactSpoilers("a ||b")).toBe("a ||b");
    expect(redactSpoilers("\\|\\| ||a\nb||||||")).toBe("|| [spoiler]");
    expect(parseSpoilers("||x||".repeat(51)).filter(p=>p.kind==="spoiler")).toHaveLength(50);
  });
  it("bascule la sélection et fusionne les passages",()=>{
    expect(toggleSpoiler("abcd",1,3)).toEqual({text:"a||bc||d",selStart:3,selEnd:5});
    expect(toggleSpoiler("a||bc||d",4,4).text).toBe("abcd");
    expect(toggleSpoiler("||aa|| et ||bb||",3,13).text).toBe("||aa et bb||");
  });
  it("compare les avis Goodreads dans la même représentation",()=>{
    const s="Un ||secret|| et ||un autre||.";
    const remote=toGoodreadsText(s);
    expect(fromGoodreadsText(remote)).toBe(s);
    expect(planReviewText({base:s,local:s,incoming:reviewToText(remote),locked:false})).toMatchObject({apply:false,conflict:null});
  });
});
