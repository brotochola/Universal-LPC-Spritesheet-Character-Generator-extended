# Extended actions

The extended actions are new animations built **out of the standard LPC frames**:
the character is cut into pieces (legs, upper body, arms, head, back hair,
backpack...) and every frame of the new action lists which pieces to draw, where,
rotated and scaled how. Nothing is interpolated: every frame is explicit.

So far, for the `male` and `female` body types:

- **Shotgun, M16 and AK47**: walk, run and shoot in the 4 directions (the
  shotgun fires once, pumps and ejects a shell; the rifles fire a three-round
  burst, a casing per shot). The weapon art lives in
  [`spritesheets/extended/`](../../spritesheets/extended/) (`shotgun.png`,
  `m16.png`, `ak47.png`). How the gun is held: LPC poses with the arms as drawn
  (none turned; from the side one moved), checked against how LPC's own artists
  hold the crossbow and the bow, and against a PixelLab render of the character
  with a rifle and an edit of an exported frame (used only as references):
  - walking and running from the side, low ready, the muzzle forward (running too:
    `RUN` holds the gun at the chest turned 20° down, the stock behind), the far
    hand's fist drawn again over the handguard when walking (`gripfist`), so it
    closes on the gun; shooting from the side, at the
    shoulder: the whole gun **in front of the face**, its top just under the eye
    and the stock against the cheek, with the walk's head (`walk_*_0`, the eye
    open; glued at the neck) on LPC's archer nocking (`shoot_*_4`): the far arm
    forward under the handguard (that fist drawn again over the gun), the near
    arm, folded at the chest, moved 8 px forward and 2 up, under the head, its
    hand drawn again over the pistol grip. LPC never draws the back of the torso
    behind that arm: the archer's back once the elbow is up (`shoot_*_6`, from
    under the shoulder to the waist) goes under the body;
  - walking or running towards the viewer, the rifle **across the chest**, level,
    resting in both hands (right hand at the pistol grip, left hand under the
    handguard, muzzle to the shooter's left), from LPC's spellcast pose;
  - shooting towards the viewer, the bow pose seen from the front (right hand at
    the cheek, left hand forward) with the gun leaning from the cheek to the
    support hand, muzzle towards the camera;
  - from the back the gun is **behind the body**: walking, only the muzzle
    shows over the left shoulder; shooting, it is held up by the right side of
    the head (the elbow up, like LPC's bow) and the barrel shows beside the head
    (the muzzle rises when firing); the left elbow, which LPC's bow pose hides,
    comes from `spellcast_up_2`, its hand forward on the gun.
- **Pistol and revolver** (one-handed): walk, run and shoot in the 4 directions
  (`pistol.png`, a black 9 mm semi-automatic, and `revolver.png`, a steel .44
  Magnum with a wooden grip). The pistol fires a double tap and ejects a casing to
  the shooter's right with every shot; the revolver fires two heavier shots and
  ejects nothing; no muzzle flash. A handgun is held in the right hand alone, so
  walking and running the character is LPC's own frames as drawn (`frame`
  pieces): only the fist is cut out of the frame (`<frame>.gunhand`) and drawn
  again over the grip; shooting, the frame is drawn in its layer groups so the
  head can drop the hanging locks of hair (see below).
  - Walking and running: LPC's `walk` and `run` frames with their natural arm
    swing. The right fist is found in every frame on the arm mask (`hand_info` in
    `build_guns.py`: the last pixels of the arm, and the forearm before them) and
    the gun hangs from it pointing down and forward. From the side (the arm on the
    camera side; `left` mirrors `right`) it points forward, never straight down:
    walking it turns with the forearm, 45° to 60° below the horizontal
    (`WALK_MAX_ANGLE`), and running it turns with the arm's swing, level and
    pointing where the character runs with the arm stretched forward, 45° down with
    it back (`RUN_ANGLES`); towards the viewer
    it hangs straight down from the hand on the viewer's left, seen edge-on (its
    flat side faces the leg, as in a PixelLab reference render), held in front of
    the hand and drawn over it, only the barrel showing below the fist
    (`<weapon>_edge`, `edgecenter`, `CARRY_BARREL`); away from the viewer it is in
    the hand
    on the viewer's right, in front of the body, so it is drawn behind it and only
    what sticks out shows. When the arm swings behind the body, the gun goes
    behind it too.
  - Shooting: LPC's archer after the release (`shoot_*_10`). From the side the
    arm is straight out at shoulder height towards the target, the other hand on
    the hip, the gun level in the fist and flipped up by each shot (the revolver's
    grip `shootlift` higher in the fist, its barrel over it). Towards the
    viewer the fist is out at shoulder height and the gun's front view (muzzle at
    the viewer) is drawn over it. Away from the viewer the frame is mirrored (so
    the arm hidden in front of the body is the right one) and the right arm of the
    rifles' pose (`shoot_up_6`, raised, the hand by the head) holds the gun: its
    top shows over the fist.

  Towards the viewer and from the side, the shots, the aims and the strikes drop
  the locks of long hair LPC lets hang in the air beside these poses (meant to lie
  over a weapon): from the chin down the head keeps only what lies over the body
  (`onBody`). Away from the viewer LPC cuts long hair flat where the bow arm is: the
  standing frame's hair (`walk_up_0`) goes under it from a little above the waist,
  around the arms, so it keeps its natural edge.
- **Aiming and melee with every gun**, in the 4 directions, made of the shots' own
  poses and LPC's frames (no new art but a few more turned views of the guns), all
  `bake: false` (the shotgun's too):
  - `<w>_aim` (*Pistol aim*...): standing in the shot's held pose (its first frame,
    pixel for pixel, so a game goes from aiming to shooting without a pop), with no
    recoil, flash or casing, breathing: the pose is cut into legs, torso and arms
    (raised hands included, with a pixel around them) and the whole upper body (the
    torso, the head, the arms, the hands and the gun, one rigid block) sinks a pixel
    and comes back while the legs stay (2 frames, 650 ms each, `loop: true`; the
    muzzle point moves with it);
  - `<w>_aim_walk` (*aim walk*): that upper body as one rigid block over LPC's walk
    legs (frames 1-8 at 100 ms, like `<w>_walk`), the arms and the gun with it, so
    the hands never leave the gun; the block bobs a pixel where LPC's walk does (its
    head a pixel lower). Its waist is set on the walk's hips (`waist_dx`, in their
    middle when the torso is narrower), and the walk's own waist (belt, waistband)
    goes over the bottom of the torso, which ends `WALK_WAIST` rows higher than the
    standing one (`.aim-torso-walk`), so the join is LPC's. From the side the walk's
    near hand swings over the hips and the far thigh (frames 1, 2 and 8: `HIPS_MIN`)
    and cut out it leaves holes, so the hips of the archer's frame (`shoot_*_6`, both
    arms up off them) go under the legs there. Towards and away from the viewer the
    aiming torso is turned a little (the bow pose) over legs that walk straight;
    `<w>_aim_back` (*aim walk backwards*) is the same frames in reverse, for
    retreating. A 4-direction game strafes with `<w>_aim_walk` while the sprite moves
    across;
  - `<w>_butt` (shotgun, M16, AK47, *butt strike*), 6 frames (120, 110, 110, 150, 130,
    130 ms). From the side it is built on the aiming pose (`Author.butt_lunge`, both
    hands on the gun at the chest and face): pulled back a pixel with the gun swinging
    up (muzzle up, stock down), turned round (the stock in front, the torso two pixels
    back), then the hit, held: a big lunge (`LUNGE` px forward, a pixel down) on LPC's
    half-slash legs (`halfslash_*_3`: the front leg forward, the back leg stretched,
    their hips under the waist), the gun and the hands a little up (`BUTT_RAISE`), the
    stock leading at face height and the barrel back across the face, a 2 px light
    smear behind the stock; coming back (`halfslash_*_1`), and the aiming pose. Towards
    the viewer LPC's thrust: the
    gun seen from its butt in the clasped hands, its far end behind the head like
    LPC's spear, then the stock end-on at the middle of the chest (`<w>_buttend`, a
    light butt plate in its rim); away from the viewer it is in front of the body,
    so drawn behind it, and only the stock shows, over the right shoulder on the hit;
  - `<w>_whip` (pistol, revolver, *whip*), 5 frames: a pistol-whip, a downward chop
    of the gun hand, LPC's frames and the gun turned with the swing: cocked up over
    the raised fist, then the hit with the forearm below the horizontal and the
    barrel pointing down (held 140 ms, a 1 px light smear from the wind-up), then
    down. From the side LPC's slash played backwards from its raised arm (frames 2,
    5, 3, 2, 2: the head stays at one height); away from the viewer the arm out to
    the side, then up by the head with the gun pointing forward over the fist (the
    hit), then down in front of the body; towards the viewer from the aiming pose,
    the archer's hand raised by the head (`shoot_down_7`), then the hit across the
    chest (the right arm of `spellcast_down_2`, its fist at the middle of the
    chest, on the aiming pose's body), then the arm down at the side with the gun
    hanging, pointing down, to the end. The revolver swings a drawing of its own
    with a bulging cylinder and a dark grip (`whipside`, `<w>_wd<a>`).

  The strikes have `loop: false` and an event `hit` on the strike (the fourth frame
  of the butt, the third of the whip), with a `hit` point where it lands; every frame
  keeps its `muzzle` point. A black gun over black clothes (the rifles aimed at the
  viewer, the whip's hanging pistol) has a mid-grey outline (`RIM`) instead of
  the dark one.
- **Fall forward / fall backward**, each in the 4 directions the character can
  be facing, ending face down or face up. Made only of drawings the sheet already
  has, moved, rotated and mirrored (never stretched):
  - forward, `down`: LPC's own `hurt`; `right`: tips over around the feet,
    twists while falling (`1h_slash_right_2`) and lands **seen from behind**
    (`shoot_up_2`, `shoot_up_11`, `thrust_up_5` turned 90°), so the face never
    shows; `left`: the same drawings mirrored (`sx: -1`) and turned the other
    way; `up`: from behind it leans over to its left (`idle_up_0` turned 25°) and
    twists down through the left fall's back views (`shoot_up_2`, `shoot_up_11`,
    `thrust_up_5`, mirrored), ending in the same pose as falling left;
  - backward, `right`/`left`: tips over backwards with the arms flying up
    (`spellcast_*_4`, `_5`) and stays on the ground like that, face up. Turned
    around the feet the lying body would stick out of the cell, so every frame
    moves along x as it turns (up to 26 px, by how far it has turned) until the
    lying body is in the middle of the cell, never past its edges (the base
    body; long back hair can hang a few pixels below it). `down`
    and `up` end lying sideways on the back too, as the side falls do: a body
    lying along the screen's vertical (feet towards or away from the camera)
    does not match the projection, while in a sideways lying pose the image
    height is the height above the floor. They fall over their right shoulder:
    `down` is jolted (`hurt_1`), flings the arms out leaning 30° to screen left
    (`spellcast_down_4`), then ends as falling right does (the head to the
    left); `up` bends the knees (`jump_up_1`), flings the arms out leaning 30° to
    screen right (`spellcast_up_4`), then ends as falling left does (the head to
    the right).

  No new art and no baked rows: they only exist in the JSON.
- **Blown apart** is not an action: the game throws the pieces itself (a
  particle system). The export carries them in `parts.blown` (see *The exported
  JSON*): the standing character (`walk_*_0`) cut into a dozen pieces at build
  time, in the 4 directions (head with its back hair, upper arms and forearms
  found with the arm masks, chest with the gear, hips, thighs, shins and feet),
  each piece with its own centre as pivot, in the atlas and in the lighting maps
  like any other piece.
- **Shot deaths**, in the 4 directions, made of drawings the sheet already has
  (whole frames and the falls' own compositions). Events: `hit` on the second
  frame, `down` on the last:
  - `die_shot_gut`: clutches the wound (`spellcast_*_2`, hands on the belly),
    doubles over and goes down: on the knees then face down towards the camera
    (LPC's `hurt`), or tipping forward onto the face (the end of *fall forward*;
    facing away from the camera leaning to its left first, so it ends lying as when
    falling left);
  - `die_shot_knockback`: hit hard, thrown off the feet onto the back: *fall
    backward*, in place (the feet stay at the action's `ground` point). The game
    carries the character away from the shot (see *Shot, thrown back in a game*);
  - `die_shot_spin`: hit in the shoulder, jerked a quarter turn round with the arms
    flung out (`spellcast_*_4` of the next direction clockwise seen from above) and
    back, then drops (LPC's `hurt` facing the camera, *fall forward* otherwise, from
    its 55° frame; facing away from the camera it ends lying as when falling left).
- **Looking to one side** (`walk_look_<t>`, `run_look_<t>`, `idle_look_<t>`,
  no weapon): walking, running or standing in any of the 4 directions while the
  head turns towards `t`, a **screen** direction (`up` is towards the top of the
  screen, away from the camera; labels *Walk, looking up*...). LPC's walk
  (frames 1-8), run (0-7) and idle with the body, gear and backpack of the
  direction the character moves, and the head group (head, face, hair, hats) and
  back hair of the same frame of direction `t`, so any character works. See
  [Looks](#looks) below.
- **Phone**, in the 4 directions: a smartphone held in both hands in front of
  the chest (LPC's `spellcast_*_2`, the hands together: a texting pose), in two
  pairs: `phone_look_idle` / `phone_idle` (standing, 6 frames, 1.3 s loop:
  breathes a pixel, the screen scrolls, and looking at it, a small nod) and
  `phone_look_walk` / `phone_walk` (LPC's walk legs, frames 1-8 at 125 ms like
  LPC's `walk`; the upper body, the phone and the head are one block that does
  not bob, so the head stays still while the legs walk). In each pair the first looks
  down at the phone and the second looks ahead; the two have the same frames,
  timing and layers but the head ones (`head`, `face`, `hair`, back hair), so a
  game can swap them on any frame and only the head moves. The phone
  (`phone.png`, drawn by the build script) shows its back facing the camera
  (grey case, camera lens) standing on the fists, the fingers over its bottom;
  from the side it is edge-on over the hands, rising forward, the near hand's
  knuckles over it and a faint light from the screen towards the face; from
  behind it is in front of the chest, so behind the body, and only a glint of
  the lit screen shows over the right shoulder, next to the neck (none under
  long hair). Looking down: facing the camera the eyes a pixel lower (`face`
  piece with `shift`) and the head 1 px lower; from behind the head 1 px lower;
  from the side the whole head tipped 12° forward around the nape (turned with
  the app's rotation method), the back hair left hanging. The head is the pose
  frame's own in every walk frame (LPC's walk heads lean back and forth a few
  pixels, which over a still phone read as a nodding head).

- **Gestures** for an urban or police game, no weapon, in the 4 directions, made
  of drawings the sheet already has (whole frames, and pieces of them cut with the
  arm masks: legs, upper body, one arm, head, back hair, gear). No new art, no
  baked rows ([`gestures.json`](../../sources/extended/definitions/gestures.json)):
  - `hands_up` (*Hands up*): the arms go up spread (`spellcast_*_4`, event
    `raise`), then the hands stay up by the head (`spellcast_*_5`, cut at the
    waist), breathing: the upper body, the arms and the head sink a pixel and come
    back (event `hold` where the held loop starts);
  - `kneel_hands_up` (*Kneeling, hands up*): standing with the hands up, then on
    the knees (event `kneel`), the same raised-arms upper body lowered onto kneeling
    legs, breathing (`hold`). Facing the camera, LPC's own kneeling legs
    (`hurt_2`, its arms and the hands it leans on taken out) and the upper body 5
    px lower; from the side, the standing legs rebuilt: the hips and the front
    thigh go down until the knee is on the ground, the back leg's shin turns a
    quarter turn around the knee to lie back along the ground and a foot (`walk_*_2`,
    half a turn) lies behind it, sole up; from behind, sitting back on the heels:
    the seat of `sit_up_0` on the ground with the soles of the standing frame under
    it. Long back hair is drawn 3 px higher kneeling, so it rests on the legs;
  - `hit_front` / `hit_back` (*Hit from the front* / *from behind*): a short jolt
    without falling, event `hit` on the first frame, not looping: from the side the
    standing frame tips 7-9° around its feet (back from the front, forward from
    behind) and is pushed 1-2 px, then stands again; facing the camera LPC's jolt
    (`hurt_1`), facing away a flinch (`jump_up_1`), pushed 1-2 px towards or away
    from the camera.

  The loops (`hands_up`, `kneel_hands_up`) have `loop: true`.
  The first frame of `hands_up` and the first two of `kneel_hands_up` are the way
  into the pose: they have `loopFrom` 1 and 2 (the frame with the `hold` event),
  so a reader plays them once and then loops the held pose.

- **Social**, no weapon, in the 4 directions
  ([`social.json`](../../sources/extended/definitions/social.json), no baked rows,
  nothing drawn): the standing frame (`idle_*_0`) with arms of other frames
  swapped in, cut with the arm masks and the pixels a sleeve can add around an
  arm (the union of the sleeved shirts), so long sleeves come whole and leave
  nothing behind. See [Social](#social) below.
  - `talk` (*Talking*): 8 frames, 1.92 s, each arm taken from a frame whose torso
    LPC draws like the standing one (spellcast 1-3, emote 0), with everything
    around it (its sleeve and where it meets the shirt): an open hand out to the
    side, both hands in front, the hands together, a hand on the hip; the head
    nods a pixel on three of them, nothing else moves, and the last frame is on
    its way back to the first. From the side the far arm is behind the body.
    Nothing moves away from where LPC draws it, so the action has `seams: false`:
    the seam closer would only bridge a strand of hair to a hand.

- **Melee**, hand-to-hand combat for brawls, thugs and arrests, no gun, in the 4
  directions ([`melee.json`](../../sources/extended/definitions/melee.json), no
  baked rows). Made of drawings the sheet already has (whole frames, and pieces cut
  with the arm masks: the upper body, one arm, a fist, a leg, the head, back hair
  and gear); the only new art is the baton (`melee.png`). What LPC already offers
  and where it is used: `halfslash` (a lunging one-handed thrust) gives the guard,
  the cross's turning upper body and the shove's lunge, `shoot` 10 (the archer's
  straight bow arm) the jab's arm, a straight leg of the standing frame seen from
  the front the kicking leg, `spellcast` (2: the hands together at the chest; up 5
  and down 4: raised hands and open palms) the shove and the punches away from the
  camera, `slash` (a short weapon swung up from the side) and `spellcast down 5`'s
  raised arm the baton strike. LPC's `combat_idle` is a crouch with both hands
  together at the belt (a weapon's hilt), not fists up, so the guard is an action of
  its own. The repo has no baton, club or nightstick that fits: its club is a
  fantasy wooden club with oversized frames and only a reversed slash, and weapons
  are never cut into the pieces (the actions bring their own props), so the baton is
  drawn. Whole frames are never turned here, so they carry no pivot of their own
  (the same recipe as any other pack that draws them unturned):
  - `guard` (*Guard*): the fighting stance, fists up in front of the chest
    (`1h_halfslash_*_1`, legs apart), bouncing a pixel (2 frames, 200 ms each,
    `loop: true`): the upper body, arms, head, back hair and gear sink a pixel over
    the still legs (`-thighs`, `-shins`), which do not bend. From the
    side the lead fist is drawn again over the head (`-leadfist`), so a strand of
    hair in front of the shoulder does not hide it;
  - `jab` (*Jab*): the lead hand out and back. From the side the guard with its
    lead fist (the far arm, ahead of the chest) swapped for `shoot_*_10`'s straight
    arm, drawn behind the torso: half way it is still partly behind it, out it
    reaches 5-6 px past the guard's fist with the upper body 2 px into the punch,
    back a pixel short. Facing the camera the guard with the left arm cut out: half
    way that arm moves in, out only its fist is there, in front of the chest under
    the chin (the arm foreshortened behind it), the shoulders turned a pixel. Away
    from the camera the fist shows beside the head, 3-4 px clear of it (a raised
    hand of `spellcast_up_5`, behind the head and body, its forearm hidden by them);
  - `cross` (*Cross*): the rear hand with the torso turning into it. From the side
    the guard's legs throughout and halfslash's turning upper body (frame 2 half
    way, frame 3 with the rear arm straight out at shoulder height) on its hips, the
    backs of the waists matched, without halfslash's pulled-back far arm: the
    guard's lead fist stays up, pulled back to the chin, and the guard's back hair is
    kept (halfslash's flies back with a lunge these legs do not make); the fist stays
    2 px inside the cell. Facing the camera, the jab's construction with the right
    hand (no mirrored torso). Away from the camera the punching arm stays in sight in
    every frame: the guard's own right arm raised 3 px half way and 2 px on the way
    back, and out `slash_up_4`'s raised right arm on the guard's shoulder, the fist
    beside the head;
  - `kick` (*Kick*): a front kick. From the side, a push kick with the lead leg: the
    guard without its front leg stands on the rear leg (`-support`); the kicking leg
    is the standing frame's straight leg seen from the front (`idle_down_0`, from the
    hip to the shoe, `-kickleg`) turned a quarter turn, mirrored facing right so its
    lit side is on top, level at hip height, its cut hip end hidden behind the hips:
    thigh, shin and foot, the toe at x 57 facing right (6 facing left), the upper
    body leaning back 2 px. Chambered, only its thigh is turned (`-kickthigh`) and
    the guard's own shin and foot hang under the knee. Quarter turns are exact: no
    rotation method smears the leg. Facing the camera the rear leg comes up over the
    body (the knee raised), then a sole comes at the viewer in front of the belly
    (the matching shoe seen from behind, `idle_up_0`), the leg rising under it. Away
    from the camera the rear leg rises behind the body (it is in front of it), its
    foot under the seat;
  - `shove` (*Shove*): from the standing frame, the hands come together in front of
    the chest (`spellcast_*_2`, half a step in), push, and go back the same way. From
    the side halfslash 3's lunge put only 4 px ahead of the standing frame, its
    straight near arm and a copy of it 3 px higher behind the torso as the far arm
    (its own pulled-back far elbow taken out), the follow-through a pixel further.
    Facing the camera the standing frame without its arms and two open palms
    (`spellcast_down_4`'s) spread in front of the chest, the upper body leaning in a
    pixel; away from the camera the hands (`spellcast_up_5`'s) show past the
    shoulders, the arms hidden in front of the body;
  - `baton_strike` (*Baton strike*): a black nightstick (a light grey fill and
    highlight, so it shows on a black uniform), held in the swinging fist and turned
    with it; in front of the body the fist (`-batonfist`) is drawn again over the
    grip, behind it the frame's own fist covers it. From the side LPC's `slash`
    played backwards (it swings up; backwards it comes down): ready low in front,
    cocked back behind the head, coming over (always in the fist, never a second baton), the hit
    angled 25° down at head height, the follow-through down. Away from the camera
    always in the right hand: raised over the right shoulder, the hit showing the
    elbow and the baton's end over the shoulder, following through in front of the
    body. Facing the camera both arms and shoulders show in every frame: raised (the standing frame's right arm swapped for `spellcast_down_5`'s raised arm, on its own shoulder, the foreshortened baton cocked behind the head), then the standing frame's own arm brought down, the body a pixel towards the viewer and the foreshortened baton coming at the viewer from the fist, then the whole baton swung down and in. Any character can use it: the police presets need no weapon item.

  Every blow fires `hit` on one frame and gives `points.hit`, where it lands (the
  fist, the sole, the baton's tip; cell pixels). The way in is quicker than the way
  back and the hit is held longest (jab 50 ms in, 100 out, 70 + 130 back; cross 50,
  100, 80 + 130; kick 80, 150, 90 + 140; shove 90 + 70, 120, 120 + 90 + 140; baton
  from the side 100 + 120 + 50, 110, 100 + 180). The jab, the cross and the kick end
  on exactly the guard's layers and start on their first move (no guard frame in
  front), so a game chains guard, jab, cross, kick and back to the guard without a
  held frame. None of them loops but the guard.

- **Carrying a bag and panic** for an urban game, in the 4 directions, all looping,
  `bake: false` ([`carry_panic.json`](../../sources/extended/definitions/carry_panic.json)).
  One new prop, a paper shopping bag with a leek and a baguette sticking out
  (`carry_panic.png`); everything else is LPC's own drawings:
  - `bag_walk` (*Carrying a bag*) and `bag_idle` (*Standing with a bag*): the bag
    hangs from the **right** hand, the handles' top inside the fist (the fist is
    drawn again over them), its broad side seen from the side (mirrored facing
    left), its narrow side (the gusset's crease) from the front and the back, its
    bottom a few pixels above the soles. Walking it is LPC's walk 1-8 at 125 ms with
    the carrying arm hanging still: facing right (the right hand is the near one)
    the standing frame's torso with its hanging arm on the walk's legs, bobbing with
    the walk, the far arm swinging as LPC draws it, and the standing hips drawn under
    the walk's legs (taking the walk's swinging arm out of them leaves holes there);
    facing left the right hand is the far one, so LPC's walk with its near arm
    swinging and the bag **behind the body**, 3 px forward of the near hand's place
    so that hand swinging back does not seem to hold it (the far arm, which LPC swings
    out in front mid-stride, is taken out); from the front and the back the walk with
    the standing frame's arm on that side, the bag a pixel clear of the foot. The
    handles stay in the fist; the bag under them swings a pixel (forward and back
    from the side, outwards from the front and the back) on frames 2-3 and 6-7, a
    swung view of the prop (`_l`, `_r`: the rows from the rim down moved a pixel).
    Standing it is LPC's idle, 4 frames (frame 0, its 1 px breath held over two
    frames, the bag swinging on the second, frame 0), the bag going straight up and
    down with the fist;
  - `panic_run` (*Running in panic*): LPC's run legs (frames 0-7, 100 ms) under an
    upright upper body, the run's own head and hair drawn upright on it, a pixel of
    lift eased in before the run's highest frames. From the front and the back both
    hands are simply raised and still, shoulders and all: the hands-up upper body
    (`spellcast_*_5` as drawn). From the side the near arm waves high over the head:
    `spellcast_*_5`'s raised arm up and back as drawn, then turned 20° forward
    (RotSprite) until it stands up, every two frames, the far arm left out (LPC
    draws its hand as a dark blob in front of the face).
    The upright hips cover the top 3 rows of the run's legs (they turn and narrow
    mid-stride), and long back hair below the chin is drawn 10 px higher (14 from the
    side), under the rest of the hair and the body, so it ends with its own tip
    instead of streaming down to the feet;
  - `cower` (*Cowering*), `loopFrom` 3: the way down plays once: standing with the
    arms flung out (`spellcast_*_4`, event `cower`), crouching with the hands up by
    the head (`spellcast_*_5`'s arms on the jump's crouch, `jump_*_1`), landing on the
    knees with the arms over the head; then the head sinks 5 px between the shoulders
    (event `hold`) and the upper body trembles a pixel aside and back (90 ms), looped.
    Facing the camera and away from it, the gestures' kneeling legs (`hurt_2`, the
    seat of `sit_up_0` with the soles) under `spellcast_*_5`'s torso (facing the
    camera 2 px lower, hunched), each raised arm turned a quarter turn in around its
    shoulder: the forearms cross over the top of the head. A quarter turn is exact,
    so the arms keep their outlines; their root is trimmed at the shoulder (turned,
    the sleeve's cut end would show beside the neck) and the arm's underside below
    the armpit is dropped. The head is the standing frame's (no spell wind in long
    hair); kneeling, long hair below the neck is drawn 9 px higher, under the rest of
    it (from behind in the head layer, facing the camera the back hair), so it ends
    above the soles instead of running off the bottom of the cell. From the side,
    the standing torso without its arm hunched by pixel shifts only (nothing is
    turned but the arm, so every outline stays whole): the head 1 px forward in the
    crouch and 2 px forward kneeling, sunk under the forearm, over the gestures' side
    kneel, and `spellcast_*_5`'s arm raised behind turned a quarter turn over the
    head; the far
    arm is hidden behind the head, front strands of long hair end 6 px below the chin
    kneeling, long back hair hangs straight down from the head's nape;
  - `hurt_walk` (*Wounded walk*): LPC's walk legs, slow and limping: the step onto
    the good leg held 170-240 ms, the one onto the hurt leg quick, the hurt leg's pose
    held a frame (stiff), the upper body sinking 2 px on it. From the side
    `spellcast_*_2`'s upper body (both hands on the belly), bent forward without
    turning anything (the head a pixel forward and a pixel lower over the chest), its
    hips drawn under the walk's legs (where taking the walk's swinging arm out of
    them leaves holes), the hands drawn again over long front hair; from the front and the back the walk's upper body with the right arm swapped
    for `spellcast_*_2`'s (the hand on the belly, from the back the elbow out), the
    head a pixel lower, looking down facing the camera (the eyes a pixel lower), and on
    the hurt leg the upper body lurching a pixel towards the hurt side, the clutching
    shoulder a pixel lower.

- **Explosion knock-back** (*blast*): a blast throws the character into the air, it
  flies and lands face down, in three actions a game chains
  ([`blast.json`](../../sources/extended/definitions/blast.json), `bake: false`, no
  new art). The direction is the way the character **flies**: thrown that way, head
  first, it lands with the head that way, in the last pose of *fall forward* for that
  direction. The frames only draw the body (its height in the layers' `y`, its turn in
  `r`); the game moves the character across the map. See
  [Blast knock-back in a game](#blast-knock-back-in-a-game) below.
  - `blast_launch` (*Blast: thrown up*), not looping, 4 frames: the jolt with the feet
    still planted (event `launch`), then the body whipped up off the ground and tipping
    over, 0, 8, 12 and 14 px up (the rise comes first). From the side the jolt is
    `spellcast_*_4` (the arms flung) and the whip `spellcast_*_5` (the arms thrown up)
    turned 10° backwards, as if struck, both with the standing frame's head and hair
    (`idle_*_0`: long hair without the spell's wind strands), then LPC's own rising jump
    frame (`jump_*_2`) tipped 40° and 62° forwards. Facing the camera LPC's jolt
    (`hurt_1`), the arms flung out in the air (`jump_down_4`), then the flying body with
    its legs swung down to the sides on their way up; away from the camera the arms
    flung out (`spellcast_up_4`), in the air (`jump_up_4`), then the flying body with
    `jump_up_4`'s legs still hanging from its hips. 80, 60/70, 60/70 and 70/80 ms. The
    last frame is one step before the flight's first, so the flight follows without a
    held frame;
  - `blast_fly` (*Blast: flying*), looping, 6 frames of 90 ms, six different poses. From
    the side LPC's own jump frames, the arms and legs as LPC draws them in a jump
    (`jump_*_3` at the top, `jump_*_4` coming down, `jump_*_2` rising), tipped 69-79°
    towards horizontal, head first, the body 13-16 px up: the flail is the jump frames'
    own variety. Facing the camera or away from it the arms swing 28° each way against
    each other about 10° out from the head, the legs 18° out of phase with them, the
    body bobs 2 px each way and wobbles 5°;
  - `blast_land` (*Blast: landing*), not looping, starting one step on from any frame
    of the flight: the drop, 11 px up, faster than the flight's bob (60 ms), then the hit
    a pixel into the ground (event `land`, 80 ms). From the side the drop is the jump at
    the top tipped 82° and the hit the jump coming down lying flat (90°), no arms flung
    open; then it bounces 3 px on *fall forward*'s twist onto the back (`shoot_up_2`) and
    ends as *fall forward* does (`shoot_up_11`, then its last frame). Facing the camera
    the hit flings the arms and legs out, a 3 px bounce, a pixel over the ground, then
    *fall forward*'s last frame. Away from the camera it turns over towards its left
    around its feet as it drops (15°, then 50°), hits the ground on the left fall's twist
    (`shoot_up_2` mirrored, 80°), bounces on it and ends as falling left does (*fall
    forward* facing away from the camera ends that way too). The last frame is held 600
    ms (event `down`).

  The frames carry no points: the floor is the action's `ground` and the body's height
  is its height in the cell (`meta.camera`; see the game section). From the
  side the jump frames are LPC's body and gear with the standing frame's head and hair
  glued where the jump's head is (the jump's long hair has thin wind strands that float
  beside a turned body), all turning around the jump's feet. Facing the camera or away
  from it the flying body is LPC's `hurt_5` (face down, the head towards the camera),
  turned half a turn away from it, cut into a core (back hair and gear, torso and hips,
  gear, head) and four limbs, all turning around the middle of the body, so a frame with
  no swing is turned as one image; the limbs are drawn under the core with a few pixels
  of it at their joints, so a swing never opens a gap there, and the actions have
  `seams: false` (the gap between a swung arm and the body is meant). The arms are drawn
  over the head from 4 px past the shoulder, so long hair does not hide them, and in the
  air long hair beyond the top of the head is drawn 6 px nearer it, under the rest of
  the hair, so it ends with its own tip and the legs show; it comes back on the hit.
  Frames have at most 12 layers, no more than other actions draw.

## What the generator does

For male/female characters:

1. **Spritesheet (PNG)** is LPC's standard sheet as always, plus the **baked
   rows** of the shotgun's walk, run and shoot below it: ordinary 64x64 frames, one row per
   direction (`up`, `left`, `down`, `right`), so engines that only read a grid
   can use them as is. Actions with `"bake": false` (every other one: the
   rifles, the handguns, every gun's aiming and melee actions, the falls, the
   deaths, the looks, the phone, the gestures, talking, the melee, the
   bag and the panic actions, and the blast) get no rows, so the sheet does not
   grow 12 rows per weapon.
2. **The extended export** (**Extended JSON**, **ZIP: PNG + extended JSON**,
   **View in Pixi**) is a separate PNG where **every drawing appears once**, plus
   the JSON that rebuilds every animation from it, LPC's own and the extended
   ones ([`atlas.ts`](../../sources/extended/atlas.ts)):
   - every frame of the standard sheet is split by layer group (back hair,
     backpack, body, head...). Where an extended action already cut the legs of
     that frame (`walk_*`, `run_*`), the body is split into those same legs plus
     the rest, so `run` and `shotgun_run` share them;
   - identical parts are stored once: a head that only bobs up and down is one
     drawing used by dozens of frames (they share the `rect`, each has its `at`);
   - when a name is already taken by a different drawing (the shotgun's
     `run_right_3.upper` has its arms erased, LPC's own does not), the second one
     is `run_right_3.upper#2`;
   - anything outside the groups (a weapon) goes to a `rest` layer on top. Every
     split is checked pixel by pixel against the original frame, and a frame
     that cannot be rebuilt exactly is stored whole.

   For a typical character that is a ~600x600 PNG instead of the 832x3456
   standard sheet, with all 15 LPC animations, the extended actions and every
   standard frame by name.

**Download → View in Pixi** opens the
[reference reader](#reference-reader-pixi-v8) in a new tab with the current
character already loaded (no files to download). The animation preview lists the
new actions as `Shotgun walk (extended)`, `Fall forward (extended)`… and
draws them from the same atlas and JSON, like a game would.

## How pieces are cut

The renderer draws the character a second time split by layer group
([`sources/extended/groups.ts`](../../sources/extended/groups.ts)):

| Group      | Items                                                        |
| ---------- | ------------------------------------------------------------ |
| `head`     | head, face, eyes, hair, hats, glasses, earrings...            |
| `headBack` | head layers drawn behind the body (long hair, ponytails)      |
| `gear`     | backpacks and capes (`gearBack` for their layers behind body) |
| `body`     | everything else (body, clothes, legs, shoes...)               |

Weapons and tools are left out: the actions bring their own props.

Arms are found with an **arm mask**: pixels of the bare base body that a
reference sleeveless shirt + pants + shoes leave uncovered
([`pixels.ts`](../../sources/extended/pixels.ts) `computeArmMask`). The mask is
computed in the browser from the base sprites, so it works with any outfit.
Piece kinds (`PieceRecipe.kind` in [`format.ts`](../../sources/extended/format.ts)):

- `lower`: body rows below `cut`; arm pixels are removed and, where an arm was in
  front of a leg, the hole is filled with the leg colour next to it.
- `upper`: body rows above `cut` plus the arms below it.
- `arms`: arm pixels only (limited to `rects`, plus everything inside `whole`
  for clothes wider than the arm, minus `erase`).
- `body`: the whole body group minus arm pixels in `erase` and everything in `whole`.
- `head`, `headback`, `gear`, `gearback`: the matching group as is.
- `hair`, `face`: the `head` group split in two (two more sheets, see
  `HeadPart` in `groups.ts`): `hair` is the hair and the hats, `face` everything
  else on the head. They let a piece squash the hair or move the eyes apart from
  the rest of the head.

Recipe options besides `cut`, `rects`, `erase`, `whole`, `pivot` and `fill`:
`shift: { rect, dy }` moves the pixels of a rect `dy` rows, the rows it leaves
taking the row next to it (eyes moved up, the cheek below fills in);
`onBody` (a row) keeps, from that row down, only the pixels drawn over the body
group of the source frame: locks of long hair hanging in the air beside a pose are
dropped (the guns' heads, from the chin);
`dropUnderHead` drops the body pixels the head covers in the source frame (the
neck under the chin), for a body drawn in front of its head. On the group kinds
(`head`, `headback`, `gear`, `gearback`, `hair`, `face`) `erase` drops
everything inside its rects: the looks cut a head at the neck row.
- `frame`: a whole frame of the standard sheet. Nothing is cut: in the export, a
  layer that draws it becomes one layer per part of that frame, with the same
  position, rotation and scale (the parts turn around the frame's pivot).

A tiny clean-up (`despeckle`) removes blobs smaller than 6 pixels left by the cuts.

### No holes where pieces meet

Two things keep transparent pixels from showing between pieces:

- **`fill`** (recipe option, `fillGaps` in `pixels.ts`): closes gaps up to that
  many pixels wide inside a piece, with the colour next to them: the holes LPC
  leaves in back hair or backpacks where an arm covered them, or that a cut-out
  arm leaves in a torso. `body`/`upper`/`lower` only fill where the arm was (the
  arm mask and the `whole` rects), so the gap between the legs stays.
- **Seam patches** ([`seams.ts`](../../sources/extended/seams.ts)): after
  cutting, the build composes every frame and looks for transparent pixels with
  body on both sides, at most 2 pixels away, where the two sides are pieces
  that were not together: cut from different frames, or from the same frame but
  moved, turned or mirrored differently. Those pixels get the colour next to
  them, in a small `<action>_<dir>_<frame>.seam` piece drawn last. Gaps between
  pieces of one frame drawn together (an arm next to its torso) are LPC's own
  art and stay; weapons never count, so a gun is not glued to the body.

## The exported JSON (`format: "lpc-extended"`, version 3)

```jsonc
{
  "format": "lpc-extended",
  "version": 3,
  "meta": { "image": "character-extended.png", "size": { "w": 624, "h": 575 },
            "cell": 64, "bodyType": "male", "generator": "…", "rotation": "rotsprite" },

  // pieces inside the PNG; several pieces can share a rect (same drawing)
  "pieces": {
    "walk_down_1.head":   { "rect": [x, y, w, h], "at": [21, 14], "pivot": [11, 18] },
    "walk_down_2.head":   { "rect": [x, y, w, h], "at": [21, 15], "pivot": [11, 17] },
    "run_left_3.lower":   { "rect": [x, y, w, h], "at": [ax, ay], "pivot": [px, py] },
    "shotgun":            { "rect": [x, y, w, h], "at": [0, 0],   "pivot": [17, 3] }
  },

  // every frame once: LPC's standard frames by name (also those no action plays),
  // the extended ones as <action>_<dir>_<i>; identical frames are one entry
  "frames": {
    "walk_down_0": { "layers": [ { "p": "walk_down_0.body" }, { "p": "walk_down_0.head" } ] },
    "walk_down_1": { "layers": [ { "p": "walk_down_1.body" }, { "p": "walk_down_1.head" } ] },
    "shotgun_shoot_right_0": {
      "layers": [                                      // draw order
        { "p": "shoot_right_4.body", "x": -2 },
        { "p": "shotgun", "x": 27, "y": 30, "r": -8 },
        { "p": "shoot_right_4.reararm", "sx": -1 }
      ],
      "points": { "muzzle": [52, 30] }                 // geometry, for game logic
    }
  },

  // every action as a sequence of steps: the extended ones first, then LPC's own
  "actions": {
    "walk": {
      "label": "Walk", "loop": true, "source": "lpc",
      "ground": { "up": [32, 62], "left": [34, 62], "down": [32, 62], "right": [30, 62] },
      "directions": { "down": [ { "f": "walk_down_1", "t": 125 }, … ] }
    },
    "shotgun_shoot": {
      "label": "Shotgun shoot", "loop": false, "source": "extended", "ground": { … },
      "directions": {
        "right": [
          { "f": "shotgun_shoot_right_0",              // the frame it shows
            "t": 60,                                   // duration (ms)
            "events": ["fire"] }                       // fired when the step starts
        ]
      }
    }
  },
  // loose pieces no action plays, for a particle system (optional; see below)
  "parts": {
    "blown": {
      "down": { "rupperarm": ["walk_down_0.blown-rupperarm"],
                "chest": ["walk_down_0.blown-gearback", "walk_down_0.blown-chest",
                          "walk_down_0.blown-gear"],
                "head": ["walk_down_0.blown-headback", "walk_down_0.blown-head"] }
    }
  },
  "credits": [ … ]
}
```

**Frames and steps (version 3).** A frame is geometry: its layers and its `points`. A
step of an action is sequence: the frame it shows (`f`), how long (`t`) and the events it
fires. A frame used by several actions or steps is written once (the male default
character: 2048 frames; the JSON is 1.41 MB instead of 2.09 MB in version 2, 87 KB
instead of 114 KB gzipped, as in the `.lpc`). Readers resolve the steps on load
(`resolveExtendedDocument` in [`format.ts`](../../sources/extended/format.ts), the Pixi
reader's `resolveDocument`), and still read version 2 files, whose steps carry their
`layers` and `points` inline. The generator keeps frames inline internally; only the
export (`toFileDocument` in [`document.ts`](../../sources/extended/document.ts)) writes
version 3.

**Loose parts.** `parts.<set>.<direction>` lists fragments by name, each the pieces
drawn together, in draw order; the fragments are listed in draw order too. Drawn
where they rest (`at`, no transform) they are the frame they were cut from. `blown`
is the standing character (`walk_<dir>_0`) cut into 11 fragments (`head`, `chest`,
`hips`, `lupperarm`/`rupperarm`, `lforearm`/`rforearm`, `lthigh`/`rthigh`,
`lshin`/`rshin`; 9 from the side, where the far arm is hidden) for a game to blow
apart with its own particle system: turn each around its `pivot` (the fragment's
centre) and move it. A piece the character has no pixels for is left out (no gear
without a backpack).

LPC's own animations use the app preview's frame cycles at 8 FPS (`walk` plays
frames 1-8, `idle` holds frame 0 twice as long...); `hurt` and `climb` have one
row, so their 4 directions are the same frames.

**Action semantics.** `loop: false` plays once and holds the last frame. A loop
restarts at frame `loopFrom` (optional, default `0`, the same index in every
direction): the frames before it (raising the hands, kneeling) play once, then the
held pose loops. The app preview, the Pixi reader and the benchmark all follow it:
with `ends[i]` the time frame `i` ends, a clock `ms` past the action's `duration`
maps to `start + (ms - start) % (duration - start)`, `start = ends[loopFrom - 1]`.

**Layer semantics.** A piece rests at `at` (its top-left inside the 64x64 cell;
character pieces keep the position they had in the source frame, props rest at
`0,0`). A layer draws it with its top-left at `at + (x, y)`, rotated `r` degrees
(clockwise) and scaled `sx`, `sy` around `pivot` (relative to the piece). Negative
scale mirrors. `a` is alpha. Omitted values are `0` / `1`.

- Canvas: `translate(at + xy + pivot) rotate(r) scale(sx, sy) drawImage(piece, -pivot)`
- Pixi: `anchor = pivot / size`, `position = origin + at + xy + pivot`, `rotation = r·π/180`

Every piece is a rectangle of the same PNG, so a whole crowd can be drawn with a
single Pixi `ParticleContainer` (one `Particle` per layer).

**Camera and floor (for lighting and games).**

- `meta.camera = { "view": "lpc", "yIsHeight": true }`: every frame of every action is
  drawn with LPC's fixed 3/4 camera, and inside a cell the distance a pixel is above
  the action's `ground` point is its height above the floor. Bodies lying on the floor
  are drawn sideways (from the side, or as when falling left), so the rule holds in
  every frame, lying ones included. The game engine picks its own projection.
- `ground` on an action, `{ up: [x, y], left: …, down: …, right: … }`: the cell point
  the character stands on in each direction, the soles of the standing frame. The
  export writes it on every action (`groundPoint()` in
  [`format.ts`](../../sources/extended/format.ts): `[32, 62]` facing the camera or away,
  `[34, 62]` facing left and `[30, 62]` facing right, `[35, 62]` / `[29, 62]` for the
  female body: measured on the base body); it stays where the feet stood while the body
  is in the air or lying. Game movement (a knock-back, a flight) is done in code.
- `points.ground` on a frame would override it where a body slides along the floor
  inside the cell; no action does now.

**Lighting maps.** The ZIP and the `.lpc` carry two more PNGs with exactly the size and
rects of the atlas (`meta.maps`), so a piece's UVs read them too:

```jsonc
"maps": { "normal": "character-extended-normal.png",
          "height": "character-extended-height.png", "heightScale": 16, "space": "card" }
```

- **normal**: RGB = the card-space normal, x along the sprite's width, y up the sprite,
  z out of it towards the camera, each 0..255 = −1..+1; A = the atlas alpha.
- **height**: the *relief*, not an altitude: how far the pixel bulges out of its card,
  along the camera ray, in px × `heightScale` (16: 1/16 px steps up to 15.9 px; R = G =
  B); A = the atlas alpha.

They come from a port of the "relieve" mode of the user's *Luz 2.5D* scene
([`relief.ts`](../../sources/extended/relief.ts)): every silhouette part is inflated by
its thickness (distance to the edge, max-filtered: cylinders and domes), plus the
painted detail, then shape from shading turns each normal towards the angle with the
estimated painted light that explains its brightness. It runs on each **whole source
frame** of the standard sheet and the pieces are cut from it with their own masks
([`piece-maps.ts`](../../sources/extended/piece-maps.ts)), so a cut edge has no false
bevel; pixels the frame does not show take the nearest one it does; props get their own
relief. Pre-turned pieces turn their maps with them (nearest, then the vectors are
turned and mirrored). A layer's own `r`, `sx` and `sy` are the reader's job. The maps are made only when exported (the atlas is built a second time
with them); `.lpc` stores them as `maps: { normal, height }` PNG bytes, and readers
without lighting ignore them.

## Turned layers (rotation methods)

Most layers are drawn as cut, mirrored or turned by quarter turns, which are
exact. Some are turned by other angles: the falls seen from the side (20°-80°)
and some gun views. Nearest-neighbour turning breaks 1 px outlines into steps,
so the **Rotation** select in the Download panel offers several ways to draw them:

| Method | What the export holds | Look |
| --- | --- | --- |
| Nearest | the layer keeps its `r`; the canvas or the game turns it | crisp, broken outlines |
| Bilinear | pieces turned once with bilinear filtering | smooth, soft edges, new colours |
| RotSprite (default) | pieces turned once with RotSprite: Scale2x three times (8x), sampled at the turned position | crisp, palette kept, continuous outlines |
| cleanEdge | pieces turned once with torcado's cleanEdge ([`clean-edge.ts`](../../sources/extended/clean-edge.ts), a CPU port of the shader, dark outline colour first) | crisp, palette kept, solid outlines |

Every method but nearest bakes the turn: the layer draws a pre-turned piece
(`idle_right_0.body@rotsprite25`) without `r`, `sx` or `sy`, so every reader
(the canvas preview, the baked rows, Pixi, a `.lpc` file in a game) shows it with
no rotation at runtime and no filtering choice to make. The parts of one frame
that turn together (the body and head of a fall) are turned as one image and
split again, so their edges still match ([`prerotate.ts`](../../sources/extended/prerotate.ts),
[`rotate.ts`](../../sources/extended/rotate.ts)). The cost is a few dozen more
pieces (about 6% more atlas). `meta.rotation` names the method, and the choice
is saved with the character (clipboard JSON and `.lpc`).

## The `.lpc` file

**Download → Character file (.lpc)** puts one character in one file: the
extended export (atlas PNG + the JSON above) and the editor configuration that
recreates it. A game loads it, and **Download → Open .lpc** opens it again in the
generator, editable.

**A `.lpc` is a ZIP**, renamed: open it with any unzip tool, or read it in a game with
any ZIP library. DEFLATE, written without dependencies
([`sources/extended/zip.ts`](../../sources/extended/zip.ts), `CompressionStream`), with
the same files as **ZIP: PNG + extended JSON**
([`sources/extended/lpc-file.ts`](../../sources/extended/lpc-file.ts)):

```text
lpc.json                       { "format": "lpc", "version": 2,
                                 "doc": "character-extended.json", "character": "character.json" }
character-extended.json        the extended JSON (format "lpc-extended", version 3)
character-extended.png         the atlas (meta.image)
character-extended-normal.png  the lighting maps (meta.maps), same layout as the atlas
character-extended-height.png
character.json                 the editor configuration
credits.txt, credits.csv
```

- Read `lpc.json` first; without it, the names above. The JSON's `meta.image` and
  `meta.maps` name the PNGs.
- The atlas is a palette PNG when it has 256 colours or fewer (a character has 50-60):
  exactly the same pixels, about 70% smaller
  ([`sources/extended/png.ts`](../../sources/extended/png.ts)).
- `character.json` is what **Export to Clipboard (JSON)** gives (version 2, `bodyType`,
  `selections`, the URL…), without the layer list.

Every reader opens it: the app's **Open .lpc** and the lit viewer (`decodeLpc`), and
the Pixi reader's `readLpc` (also the benchmark's), which carries its own small unzip
(the central directory and `DecompressionStream("deflate-raw")`). For the male default
character it is 1.59 MB, against 1.57 MB for the same contents in the old container.

**Old files** (until this version): `"LPC"`, a version byte (1), then the gzip of a
[Pack2](https://github.com/brotochola/json_binary_pack) document
`{ format: "lpc", version: 1, doc, png, character, maps }`. Every reader still opens
them (`"PK"` vs `"LPC"` in the first bytes);
[`sources/extended/pack2.ts`](../../sources/extended/pack2.ts) is kept only to read
them. Any other first bytes are refused ("Not a .lpc file"), as is a newer version.

## Baked spritesheet (ZIP: Spritesheet + JSON + maps)

The Download panel has two families: **Layered (small atlas)** (Extended JSON, ZIP: PNG +
extended JSON, `.lpc`: every drawing once, frames rebuilt from layers) and **Baked (full
spritesheet)**: **ZIP: Spritesheet + JSON + maps**
([`classic-sheet.ts`](../../sources/extended/classic-sheet.ts)), for engines that only
read a grid. The select next to it picks what is baked: **LPC + all extended actions**
(the default: every action of the export) or **LPC only**. The ZIP holds:

- `spritesheet.png`: one row per action and direction (up, left, down, right), in the
  export's action order, every frame drawn from the atlas with its layers. Actions whose
  frames leave the 64 px cell (falls, deaths, the blast, some gun views) get 128 px cells,
  the 64 px cell sitting at (32, 48) inside them. Rows wrap into a new column at 8192 px,
  so the sheet stays under a 16384 px texture (4032×8192 for the male character).
- `spritesheet.json`, Phaser / Pixi-like:

  ```jsonc
  { "meta": { "format": "lpc-classic-sheet", "version": 1, "image": "spritesheet.png",
              "size": { "w": …, "h": … }, "cell": 64, "baked": "all",
              "camera": { "view": "lpc", "yIsHeight": true },
              "maps": { "normal": "spritesheet_n.png", "height": "spritesheet_h.png",
                        "heightScale": 16, "space": "card" } },
    "frames": { "walk_down_1": { "frame": { "x": 64, "y": 0, "w": 64, "h": 64 },
                                 "duration": 125, "events": […], "points": {…} } },
    "animations": { "walk": { "label": "Walk", "source": "lpc", "loop": true,
                              "loopFrom": 0, "cell": 64,
                              "ground": { "down": [32, 62], … },
                              "directions": { "down": { "x": 0, "y": 0,
                                                        "frames": ["walk_down_0", …] } } } },
    "credits": [ … ] }
  ```

  `ground` and `points` are in the row's cell (offset by (32, 48) in 128 px cells);
  `meta.camera` means the same as in the layered export: Y above `ground` is height.
- `spritesheet_n.png` and `spritesheet_h.png`: the lighting maps, made with the `.lpc`'s
  relief generator ([`relief.ts`](../../sources/extended/relief.ts)) on each drawn frame
  (identical frames once), with the same encodings (card-space normal, relief × 16, A =
  the sheet's alpha), so lighting matches both families.
- `credits.txt` and `credits.csv`.

For the male character with everything baked: about 9.6 MB zipped (the normal map is
most of it), about 30 s on a 4-core VM (the reliefs). **Normal + height maps** (next to
**Spritesheet (PNG)**) now runs the same generator, cell by cell, on the spritesheet.

## Reference reader (Pixi v8)

[`tools/extended-viewer/index.html`](../extended-viewer/index.html) (published next
to the app as `extended-viewer.html` by
[`vite/vite-plugin-extended-viewer.ts`](../../vite/vite-plugin-extended-viewer.ts)) is a single
HTML page with the reader (`ExtendedSheet` + `ExtendedCharacter`, ~350 lines,
shown in the page itself) and a viewer around it. It loads the PNG and the JSON
(file pickers or `?png=…&json=…`) or a `.lpc` file (file picker or `?lpc=…`;
in code, `await ExtendedCharacter.fromLpc("guard.lpc", container)` or
`ExtendedSheet.fromLpc(source)`, where the source is a URL, a `Blob` or an
`ArrayBuffer`), plays every action in the 4 directions with
one `ParticleContainer`, next to the baked frames when there are any, and shows
the JSON of the current frame and the pieces it uses. Pause and step with ◀ ▶;
"Piece boxes" outlines every layer, rotated as Pixi draws it. "Filter" switches
the texture between nearest (pixel art, the default) and bilinear while it plays
(`sheet.scaleMode = "linear"`).

To get a page that opens from disk with characters already inside (PNG as a data
URI, no server, no file pickers):

```bash
python3 tools/extended-viewer/embed.py demo.html \
  "Redhead=character-spritesheet.png,character-spritesheet.json" \
  "Other=other.png,other.json"
```

### In a game

```js
const sheet = new ExtendedSheet(doc, image); // once per exported character
const layer = createLayerContainer(sheet); // one ParticleContainer per PNG
app.stage.addChild(layer);
const guard = new ExtendedCharacter(sheet, layer); // sheet.maxLayers particles
guard.x = 100; // top-left of its 64x64 cell
guard.y = 200;
guard.play("shotgun_shoot", "right", 0); // the last argument: start part way (ms)
app.ticker.add((ticker) => {
  if (guard.update(ticker.deltaMS) && guard.frame.events?.includes("fire"))
    shoot(guard.frame.points.muzzle);
});
```

The first time an action plays in a direction, the sheet flattens it into a
clip (`sheet.clip(action, dir)`): typed arrays with the texture, anchor,
position, rotation, scale and alpha of every layer of every frame, shared by
every character. `update()` then reads arrays, and writes the particles only
when the frame changes or the character moves. Spare particles (a frame with
fewer layers than the pool) are collapsed to scale 0, so the GPU draws no pixels
for them. `show(sheet.frames(action, dir)[i])` and `sheet.frameIndexAt()` still
work, through the same clips (a frame is read the first time it is shown: to
draw a changed frame, pass a new object).

Pixi uploads every particle of a `ParticleContainer` every frame, spare ones
included, so the pool size matters in a crowd. It defaults to the widest frame
of the whole sheet (`sheet.maxLayers`, 8 to 10 for a typical character); a
character that only plays some actions can take what they need:
`new ExtendedCharacter(sheet, layer, sheet.layersFor("walk", "run"))` (a walker
draws 3 to 5 layers). Frames with more layers than the pool lose the last ones.

### GPU crowd renderer (WebGL2)

[`scripts/profile/gpu-crowd.ts`](../../scripts/profile/gpu-crowd.ts) draws many
instances of the **same** character file (one `.lpc`, or one PNG + JSON export),
each in its own action, direction and time, with raw WebGL2 and one instanced
draw call per file. The benchmark's `gpu` modes run it; the data side
([`gpu-crowd-pack.ts`](../../scripts/profile/gpu-crowd-pack.ts)) is plain
TypeScript with a Node spec.

**Static data, uploaded once per file.** The atlas is an RGBA8 texture (NEAREST,
no mipmaps, premultiplied on upload as Pixi does). The JSON becomes four data
textures, 2048 texels wide, read with `texelFetch`:

| Table | Format | Per | Content |
| --- | --- | --- | --- |
| layers | RGBA32UI | layer of a frame of a clip (16 B) | `x` atlas x, y (u16 each); `y` w, h (u12 each), alpha (u8, `(a·255)\|0`); `z` the origin, where the piece's top-left lands in the cell with rotation and pivot baked in (s16 each, 1/16 px); `w` the quad's edge directions `U = M·(1,0)`, `V = M·(0,1)` for `M = rotate(r)·scale(sx, sy)` as 2-bit codes, a GENERAL flag, a TRANSLUCENT flag and the side-table row |
| side | RGBA32F | GENERAL layer (32 B) | pivot position in the cell, pivot, `r` (radians), `sx`, `sy`: any angle or scale, placed with Pixi's own arithmetic |
| clips | RGBA32UI | action × direction (16 B) | first LUT slot; slot length `q` (ms), loop flag; duration; loop start (end of frame `loopFrom - 1`) |
| LUT | R32UI | `q` ms of a clip (4 B) | the frame shown then, as a frame word: first layer row (24 bits) and layer count (8 bits); one more slot holds the last frame for `t >= duration` |

Every layer the generator writes is turned by quarter turns and mirrored by ±1
scales (other angles are pre-turned pieces), so its quad is `origin + U·cx·w +
V·cy·h` with integer numbers: exact. Anything else goes to the side table. `q` is
the GCD of a clip's frame durations, so every frame boundary is a slot boundary
and the frame lookup is one fetch, no search. A layer whose piece the JSON lacks
has a 0x0 quad. For the male character of the table below (97 actions, 388 clips,
2476 frames, 12043 layers, atlas 912x806): atlas 2.80 MB, layers 192 KB (16 B
each), side 16 B (none), clips 6.1 KB, LUT 64 KB (16007 slots): 3.06 MB in all,
packed in about 30 ms.

**Per character, written only when it changes.** `POS` (8 B: x, y as f32, the
top-left of the 64x64 cell, like `ExtendedCharacter.x`/`y`) and `ANIM` (8 B:
start time in ms as u32, which wraps safely; clip index u16; playback rate f16):
16 bytes. `gpu-motion` adds `VEL` (8 B: vx, vy in px/s), `gpu-cpuframe` adds
`FRAME` (4 B: the frame word). `GpuCrowd` keeps them in typed arrays, marks the
characters that changed and uploads the changed ranges with `bufferSubData`
(near indices merged, one span when they are many).

**Per frame.** One uniform, the clock (`uTime`, integer ms), and
`drawArraysInstanced(TRIANGLE_STRIP, 0, 4, characters × L)`, L being the most
layers a frame of the crowd's clips draws (12 for the default actions). Instance
`i` is layer `i % L` of character `i / L`; per-character records come in with
`vertexAttribDivisor(L)` (`gpu-tex`: from textures by `gl_InstanceID / L`;
`gpu-pull` draws `6 × characters × L` vertices without instancing and finds the
quad from `gl_VertexID / 6`, because some GPUs, and SwiftShader, run tiny
instances badly). The
vertex shader takes `elapsed = time - start`, applies the clip's loop or
`loopFrom` or holds the last frame (the reader's `ExtendedClip.indexAt` rule, in
integers), reads the frame word from the LUT, fetches its layer `i % L` and
places the quad; a layer the frame does not have collapses to a point outside
the view. Bytes per frame: `gpu`, nothing but the uniform while nothing
changes (a one-shot that ends or a new action is one 8-byte record); walking
moved by the CPU, 8 B per character; `gpu-motion`, nothing until a character
wraps or restarts; `gpu-cpuframe`, 4 B per character.

**Depth and alpha.** No sorting: a 24-bit depth key per quad, from the ground y
(the cell's y, 15 bits over the view: lower on screen is nearer), then the
character index modulo 2^(8 - layer bits) (later is nearer, as Pixi draws in
order), then the layer index (later is nearer), with `LEQUAL`. The first pass
draws every opaque layer with depth writes and discards texels with alpha < 0.5.
Layers with `a` < 1 and pieces with soft alpha (the smears, alpha 200; 89 layers
of the male character, 2 of them `a` 0.45) are TRANSLUCENT: the first pass skips
them and a second pass, drawn only while some character plays a clip that has
one, blends them (premultiplied, `ONE, ONE_MINUS_SRC_ALPHA`, as Pixi) with the
depth test and no depth writes. They are right against every opaque layer.

**Correct.** `npm run bench:viewer -- --data <dir> --check` and
`tests/profile/gpu-crowd_spec.ts` draw clips in a grid with the reader and with
the renderer and compare the pixels: every action of the male character in every
direction at 13 times, 4.4 million character pixels per mode, and a synthetic
character with 30° and 12.5° turns, ×2 and ×0.5 scales, alpha and soft pieces,
are identical in all five variants.

**Measured** headless (`npm run bench:viewer -- --data <dir> --move both
--length quick --mem-frames 0`, the default actions, the male character; 20000
and 50000 with 30 timed frames), Chromium on a 4-core cloud VM. **SwiftShader**
emulates the GPU on the CPU: its GPU column only ranks the modes on this machine,
and it runs each instance of an instanced draw as a draw of its own, which is
why `gpu` is slower there than `gpu-pull` (6 vertices per quad, no instancing).
CPU ms = update + render (median); upload = bytes per frame to the GPU.

| mode | chars | CPU ms | GPU wait ms | upload/frame | CPU ms moving | GPU wait ms moving | upload/frame moving |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| layered | 2000 | 2.30 | 40.2 | 2.93 MB | 2.34 | 36.3 | 2.93 MB |
| gpu | 2000 | 0.12 | 73.7 | 341 B | 0.14 | 65.6 | 16.0 KB |
| gpu-cpuframe | 2000 | 0.17 | 63.5 | 8.1 KB | 0.19 | 62.5 | 23.8 KB |
| gpu-motion | 2000 | 0.12 | 70.5 | 341 B | 0.14 | 70.6 | 1.2 KB |
| gpu-pull | 2000 | 0.12 | 42.3 | 341 B | 0.15 | 41.1 | 16.0 KB |
| layered | 10000 | 10.4 | 184 | 14.65 MB | 17.4 | 215 | 14.65 MB |
| gpu | 10000 | 0.16 | 371 | 75.2 KB | 0.55 | 322 | 153.4 KB |
| gpu-cpuframe | 10000 | 0.35 | 331 | 114.3 KB | 0.78 | 279 | 192.4 KB |
| gpu-motion | 10000 | 0.17 | 363 | 75.2 KB | 0.24 | 295 | 150.6 KB |
| gpu-pull | 10000 | 0.17 | 215 | 75.2 KB | 0.58 | 159 | 153.4 KB |
| layered | 50000 | 80.1 | 948 | 73.24 MB | 66.6 | 892 | 73.24 MB |
| gpu | 50000 | 0.45 | 1758 | 387.7 KB | 1.24 | 1250 | 778.4 KB |
| gpu-cpuframe | 50000 | 1.55 | 1556 | 583.1 KB | 2.01 | 1013 | 973.7 KB |
| gpu-motion | 50000 | 0.44 | 1678 | 387.7 KB | 0.48 | 1127 | 776.1 KB |
| gpu-pull | 50000 | 0.46 | 1008 | 387.7 KB | 1.04 | 476 | 778.4 KB |

The CPU side is what moves: at 10000 characters `layered` spends 10-17 ms per
frame building and uploading 14.6 MB of particles, the GPU modes 0.2-0.8 ms. A
still GPU crowd uploads only the records of the characters whose one-shot
restarts (a third of this crowd plays a 960 ms `shotgun_shoot`: about 58
records of 8 B per frame at 10000); `flush()` sends them as one span from the
first to the last (75 KB, one call) because more than 16 runs cost more calls
than bytes: `new GpuCrowd(character, n, variant, { maxRuns: Infinity })` sends
exactly the changed records instead. Walking costs 8 B per character per frame
when the CPU moves the crowd, and only the wraps and restarts with `gpu-motion`
(395 B at 1000, 1.2 KB at 2000; from 10000 on its scattered records are sent as spans too, 150 KB). `gpu-cpuframe` adds its 4 B per character.
On the GTX 1650 the page (**Download → Benchmark**) gives the real GPU column.

**Limits.** Two characters at the same ground y whose index differs by a
multiple of 16 (12 layers: 4 index bits) can interleave their layers where they
overlap; at different ground y the lower one is in front, where Pixi draws the
later one in front. Translucent layers of different characters that overlap
blend in instance order, not by depth. The clock is integer ms (frame durations
are rounded to ms, as the generator writes them). Filtering is nearest only (the
alpha test needs it). At most 255 layers per frame, 16M layers and 65535 clips
per file, pieces up to 4095 px, 24 days of elapsed time per action.

In a game, with one `.lpc` file:

```ts
const stage = new GpuStage(canvas); // a WebGL2 canvas
const { doc, png } = await readLpc(file); // the reader's .lpc loader
const image = await createImageBitmap(new Blob([png], { type: "image/png" }));
const guards = new GpuCharacter(stage, doc, image); // atlas + tables, once
const crowd = new GpuCrowd(guards, 5000); // room for 5000
const g = crowd.add(100, 200, "walk", "down", now); // its index
// on a game event: one 8-byte record
crowd.play(g, guards.clip("shotgun_shoot", "left"), now);
// every frame: the changed records, then one uniform and one draw call
crowd.flush();
stage.render(now, [crowd]);
```

The game keeps its own clock for events and points: `crowd.frameAt(g, now)` is
the frame word the shader computes; `guards.packed.clips[clip]` has the frame
end times, so `indexAt(clip.ends, clip.loop, clip.loopStart, now - start)` gives
the frame of the JSON whose `events` and `points` apply.

### Lit viewer (Luz 2.5D)

**Download → Luz 2.5D** opens
[`light-viewer.html`](../../scripts/profile/light-viewer.html) (published by
[`vite/vite-plugin-light-viewer.ts`](../../vite/vite-plugin-light-viewer.ts)) with the
current character and its maps; on its own it takes a `.lpc` or the ZIP's PNG, JSON and
maps. A few copies, each with its action and direction, stand on a floor in the scene's
world projection (`screen_x = X`, `screen_y = A·Y − B·Z`, A = 0.7364193217154872,
B = 0.7516549042792687, Y south, Z up). The light's floor point follows the mouse; the
wheel or Q / E turn its cone; sliders set its height, range, intensity, the ambient level,
the aperture and its soft edge, specular and shininess, the shadows' soft edge; pickers
set the light and ambient colours; checkboxes turn the floor and body shadows on; **View** shows the lit scene, the world normals (R east, G north,
B up), the height above the floor, or the light alone.

The renderer ([`gpu-light.ts`](../../scripts/profile/gpu-light.ts)) is the GPU crowd
renderer with one more table, `frameGround` (the frame's floor point per layer row),
and the two maps. Per pixel: the world point is on the frame's upright card, `up / B`
above the floor for a pixel `up` px above the ground row (`meta.camera.yIsHeight`), plus
the relief along the camera ray; the
normal goes through the layer's `rotate(r)·scale(sx, sy)` (inverse transpose), then
onto the card, which faces the camera from 28° up standing (the scene's `personaje`
elevation). Shading is the scene's: Lambert, a cone with a soft edge,
`(1 − d/range)²`, Blinn-Phong specular, ambient colour.

**Shadows** (the scene's GPU engine). Every frame the characters are drawn into a floor
heightfield, one texel per floor px (X, Y), RGBA8: the highest Z in 1/32 px and the
character index. Each opaque texel of each layer is a line from its point on the card
plus the relief to the mirrored point behind the card (a standing card gets its back
half); a body lying sideways is low in its card, so it casts a low, flat shadow. An 8x8
maxima grid lets rays skip empty floor. The floor marches each pixel towards the light
(4 shifted rays for a soft edge); a character pixel marches from 2.5 px out along its
normal and skips its own character's texels (a card does not shadow itself).

### Shot, thrown back in a game

`die_shot_knockback` falls in place: its feet stay at the action's `ground` point.
The game carries the character away from the shot, the way opposite to the one it
faces (facing right it goes left), by these distances from where it stood, at the
start of each frame: 0, 3, 8, 13, 16, 17 px along the floor (17 px in all; facing
the camera or away from it about 0.7 of that on screen, 12 px, the floor seen at an
angle), and lifts it 0, 2, 4, 2, 0, 0 screen px off the floor, a short hop over
frames 1-3. The last frame (held) moves no more.

### Blast knock-back in a game

The three blast actions draw a body thrown up, flying and landing **where it is**:
none of their frames moves the body across the ground. The game moves the
character (its `x`, `y`) along the flight, as far and as fast as it wants, and
picks the direction closest to the way it flies (away from the blast). It starts
moving once the launch's first frame (the jolt, the feet still on the ground) is
over, so the body does not slide along the ground, and stops on the hit:

```js
let phase = "launch";
c.play("blast_launch", dir); // `launch` fires on its first frame: the jolt
app.ticker.add(({ deltaMS: dt }) => {
  const events = c.update(dt) ? (c.frame.events ?? []) : [];
  if (phase === "launch" && c.time >= c.clip.duration) {
    phase = "fly";
    c.play("blast_fly", dir); // loops as long as the flight lasts
  } else if (phase === "fly" && flown >= distance) {
    phase = "land";
    c.play("blast_land", dir); // from any frame of the flight
  }
  if (events.includes("land")) phase = "down"; // the hit: it stops there
  const airborne = phase === "launch" ? c.index >= 1 : phase !== "down";
  if (airborne) {
    c.x += vx * dt; // the flight is code: the frames never move the body
    c.y += vy * dt;
    flown += speed * dt;
  }
});
```

The launch ends one step before the flight's first frame and the landing starts one
step after any frame of it, so the actions follow each other without a held or
repeated frame. The landing ends on *fall forward*'s last frame (`down`, held 600
ms), so the game can stop there or go on with whatever it plays after a fall.

The frames carry no points: the character's anchor (for sorting and physics) is the
action's `ground` (`[32, 62]` facing the camera or away from it; from the side
`[34, 62]` / `[30, 62]` facing left / right for the male body, `[35, 62]` / `[29, 62]`
for the female one), and a pixel's height above the floor is how far it is above that
point (`meta.camera.yIsHeight`), so a shadow can be placed under the body from the
frame itself.

The body is drawn above its place on the ground by its height: 0 standing and lying,
8, 12 and 14 px in the launch, 13-16 px flying (from the side), 12-16 (facing the
camera or away from it), 11 px dropping, a pixel into the ground on the hit and 3 px
on the bounce. The lying body is *fall forward*'s, so it does not centre on the ground
point: from the side (and away from the camera, lying as when falling left) its feet
are at it and it stretches about 50 px sideways; facing the camera it is LPC's
`hurt`, whose head lies on that point with the body 35 px behind it. Every frame stays inside
the 128 px slot the preview and the Pixi viewer give an extended action (x -32 to 96
and y -48 to 80 in cell pixels): the frames reach x -17 to 86 (the body lying across,
as *fall forward*'s) and y 3 to 76 (on the hit, the near arm out towards the camera).

### Benchmark

**Download → Benchmark** opens
[`viewer-bench.html`](../../scripts/profile/viewer-bench.html) (published next to
the app by
[`vite/vite-plugin-viewer-bench.ts`](../../vite/vite-plugin-viewer-bench.ts):
`https://brotochola.github.io/Universal-LPC-Spritesheet-Character-Generator-extended/viewer-bench.html`)
with the current character: the extended PNG and JSON, the spritesheet the
**Spritesheet** button saves, and where the shotgun rows are baked in it, as
blob URLs in the query (they live as long as the generator tab). Opened on its
own, the page takes the files instead: PNG + JSON (**ZIP: PNG + extended
JSON**) or a `.lpc`, plus the spritesheet for the baked crowds.

Press **Start**. Every scenario animates the same crowd (actions, directions
and phases from the seed) on a 1280x720 canvas at resolution 1, for each count
(1, 10, 100, 500, 1000, 2000; 5000, 10000, 20000 and 50000 on request) in each
mode:

- `baked`: one Particle per character showing a 64x64 cell of the spritesheet;
  `baked-trim` ("baked (trimmed)"): the same cells trimmed to their opaque
  bounding box, as a texture packer would, each a sub-rectangle of the same
  sheet (nothing is repacked) drawn at its offset in the cell (a Pixi trimmed
  texture: `orig` the cell, `trim` the rectangle);
  `baked-sprite`: the same as `baked` with Sprites (the usual AnimatedSprite
  setup);
- `layered`: this reader, `play()` then `update(dt)`; `layered-fit`: the same
  with each character's pool sized to its action (`sheet.layersFor(action)`);
  `layered-show`: the per-frame calls, `show(frames[frameIndexAt(...)])`;
- `gpu`: the [WebGL2 crowd renderer](#gpu-crowd-renderer-webgl2), no Pixi, on a
  canvas of its own: the vertex shader finds each character's frame from the
  clock; `gpu-tex`: the same with the per-character data read from textures
  (`texelFetch` by `gl_InstanceID / L`) instead of instanced attributes;
  `gpu-cpuframe`: the CPU finds each character's frame and uploads it (4 bytes
  per character per frame); `gpu-motion`: `gpu` with the walking computed in the
  shader from a velocity; `gpu-pull`: no instancing, one `drawArrays` of 6
  vertices per quad, the quad found from `gl_VertexID` and the per-character
  data read from textures (vertex pulling).

The defaults are `baked`, `baked-trim`, `layered`, `gpu`, `gpu-pull`,
`gpu-cpuframe` and `gpu-motion`. **Movement** "walking" (`--move moving`, or `both` for each
scenario still and walking) makes every character walk the way it faces at
30-70 px/s and wrap around the screen, in every mode: positions change every
frame, which is where position uploads show. Before its crowd,
`baked-trim` reads the rows of the sheet that every frame of the scenario's
actions sits on, once, and finds each frame's opaque bounds (listed under the
table, and counted in **create**); its first frame is pixel-identical to
`baked`'s. The default actions are `walk`, `shotgun_walk` and `shotgun_shoot`,
the three with baked rows, so every mode draws the same pixels (an extended
action with no baked rows is baked with the closest LPC animation, listed under
the table). The default length is quick (30 warm-up frames, 120 timed, about
half a minute in all); standard and long are 300 and 1200 timed frames. The page
reads the reader out of `extended-viewer.html` (everything up to
`// ===== READER END =====`), so it measures the code the viewer shows. **Copy
results (JSON)** and **Copy table (Markdown)** take the results away.

Reading the table (ms per frame, median / p95 / max):

- **upload/frame**: the bytes the CPU sends the GPU per frame (`bufferData`,
  `bufferSubData`, `texSubImage2D`), on the context the mode draws with (Pixi's,
  or the GPU renderer's own), mean over 30 frames counted after the timed ones;
  **draws** likewise. The JSON has them, the call counts and `uniformCalls` under
  `gl`. The GPU modes' one-time upload (atlas and tables) is listed under the
  table, once.
- **fill px/char**: the pixels of the quads drawn per character per frame (mean
  over the timed frames), transparent ones included: what the GPU rasterizes
  and blends. A baked cell is 4096; trimmed frames and layered pieces only cover
  their rectangles. The results JSON has it as `fillPerCharacter`.
- **update**: our JS, the animation and the particle writes.
- **render**: `renderer.render()`, Pixi building and submitting the frame on
  the CPU.
- **GPU time** comes from timer queries (`EXT_disjoint_timer_query_webgl2`)
  where the browser has them. Elsewhere the column is **GPU wait**: how long the
  CPU then waits for the GPU, through a 1-pixel `readPixels` (an upper bound) or
  `gl.finish()` (Chrome often returns at once). The "GPU timing" select forces
  one.
- **frame** = update + render + GPU wait. **FPS** comes from the
  requestAnimationFrame interval, so it stops at the display rate; in brackets,
  1000 / the slower of frame and GPU time, the headroom.
- **heap**: `performance.memory` after creating the crowd and its change over
  the timed frames (Chromium, where it is kept up to date).
- **create / 1st frame**: making the N characters (with the baked textures and
  the trimming), and the first render (buffer uploads, shader compiles). Load
  costs per character (read, parse, decode, the piece textures, the GPU upload,
  resolving every action) are listed under the table.

The "Filter" select measures bilinear too. Keep the tab visible while it runs,
and the generator's tab in the background (a visible one animates its previews
on the same thread).

The same page runs headless:

```bash
npm run bench:viewer -- --data <dir>
npm run bench:viewer -- --data <dir> --counts 1,100,1000,5000 --modes baked-trim,layered,layered-fit
npm run bench:viewer -- --data <dir> --length quick --mem-frames 0 --filter linear
npm run bench:viewer -- --data <dir> --reader old-index.html --out tmp/before.json
npm run bench:viewer -- --data <dir> --counts 1000,10000,50000 --modes gpu,gpu-cpuframe,gpu-motion --move both
npm run bench:viewer -- --data <dir> --check
```

`--check` runs no scenario: it draws every action in every direction of each
character with the Pixi reader and with each GPU mode of `--modes` (default
`gpu`) at 13 times (frame boundaries, loops, `loopFrom` restarts, held last
frames), compares every pixel, prints one line per mode and exits 1 when a pixel
differs (`tmp/viewer-bench-check.json`).

`<dir>` holds the exports: `<name>.json` + `<name>.png` (or `<name>.lpc`) and
`<name>.sheet.png`, or the files as the generator names them
(`character-extended.json`, `character-extended.png`,
`character-spritesheet.png`). The script
([`scripts/profile/viewer-bench.ts`](../../scripts/profile/viewer-bench.ts))
starts a bare Vite server with the two page plugins on 5179
(`VIEWER_BENCH_PORT`), opens the page with the characters in its URL in a fresh
tab per scenario, runs the scenario through `window.viewerBench`, and then
measures JS allocation and GCs over `--mem-frames` frames (CDP heap usage plus a
GC trace). It writes `tmp/viewer-bench.json` and `.md`. `--reader` benchmarks
another copy of the viewer page, for before/after; `--headed --channel chrome`
uses a real GPU. Headless Chromium draws with SwiftShader (the GPU emulated on
the CPU), so its GPU column only compares modes on one machine.

A run of `npm run bench:viewer -- --data <dir>` (standard length: 300 timed
frames; the default modes) with one character from the generator (male:
long-sleeved shirt, pantaloons, pauldrons and a longsword; 1093 pieces, up to 8
layers), headless Chromium on a 4-core cloud VM. **SwiftShader**: the renderer
emulates the GPU on the CPU, so its GPU column says nothing about a real
graphics card, which is what the page on the site is for.

Renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver) · WebGL 2.0 (OpenGL ES 3.0 Chromium) · timer query no

| mode | chars | particles (visible) | draws | fill px/char | update | render | GPU wait | frame | FPS (est.) | heap MB (Δ) | create / 1st frame |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baked | 1 | 1 (1) | 1 | 4096 | 0.00 / 0.01 / 0.04 | 0.14 / 0.21 / 2.47 | 0.71 / 1.42 / 27.5 | 0.86 / 1.85 / 27.6 | 60 (1163) | 10.8 (+1.3) | 1.09 / 106 |
| baked (trimmed) | 1 | 1 (1) | 1 | 1122 | 0.00 / 0.01 / 0.10 | 0.15 / 0.22 / 1.46 | 0.74 / 1.04 / 5.98 | 0.90 / 1.28 / 6.09 | 60 (1117) | 12.6 (+1.3) | 7.06 / 76.7 |
| layered | 1 | 8 (4) | 1 | 1649 | 0.01 / 0.02 / 0.04 | 0.14 / 0.20 / 0.23 | 0.73 / 0.93 / 5.56 | 0.89 / 1.08 / 5.75 | 60 (1124) | 10.6 (+1.4) | 8.25 / 53.5 |
| baked | 10 | 10 (10) | 1 | 4096 | 0.00 / 0.01 / 0.05 | 0.15 / 0.21 / 0.59 | 1.23 / 1.59 / 4.33 | 1.40 / 1.78 / 4.47 | 60 (717) | 10.9 (+1.3) | 1.95 / 71.1 |
| baked (trimmed) | 10 | 10 (10) | 1 | 1534 | 0.00 / 0.01 / 0.06 | 0.15 / 0.20 / 0.67 | 0.98 / 1.18 / 6.05 | 1.14 / 1.37 / 6.23 | 60 (877) | 12.6 (+1.3) | 8.47 / 79.6 |
| layered | 10 | 80 (56) | 1 | 1844 | 0.01 / 0.02 / 0.04 | 0.18 / 0.25 / 0.43 | 1.15 / 1.38 / 3.49 | 1.33 / 1.65 / 3.66 | 60 (752) | 11.0 (+1.8) | 1.67 / 56.0 |
| baked | 100 | 100 (100) | 1 | 4096 | 0.01 / 0.02 / 0.12 | 0.17 / 0.24 / 1.04 | 5.09 / 6.27 / 8.51 | 5.27 / 6.59 / 8.67 | 60 (190) | 11.6 (+1.8) | 4.90 / 75.5 |
| baked (trimmed) | 100 | 100 (100) | 1 | 1534 | 0.01 / 0.02 / 0.05 | 0.17 / 0.24 / 3.59 | 2.90 / 4.90 / 8.68 | 3.09 / 5.12 / 8.87 | 60 (324) | 12.7 (+1.8) | 10.3 / 75.4 |
| layered | 100 | 800 (517) | 1 | 1793 | 0.02 / 0.04 / 0.08 | 0.23 / 0.29 / 0.45 | 3.38 / 4.10 / 10.8 | 3.62 / 4.44 / 11.1 | 60 (276) | 12.0 (+2.6) | 7.29 / 58.5 |
| baked | 500 | 500 (500) | 1 | 4096 | 0.03 / 0.05 / 0.11 | 0.18 / 0.27 / 0.77 | 15.7 / 22.7 / 30.5 | 15.9 / 22.9 / 30.7 | 60 (63) | 11.7 (−5.6) | 4.05 / 87.1 |
| baked (trimmed) | 500 | 500 (500) | 1 | 1510 | 0.03 / 0.04 / 0.19 | 0.19 / 0.26 / 1.29 | 8.25 / 11.3 / 18.6 | 8.53 / 11.5 / 18.8 | 60 (117) | 13.3 (−3.9) | 11.8 / 94.7 |
| layered | 500 | 4000 (2656) | 1 | 1764 | 0.06 / 0.10 / 0.46 | 0.40 / 0.54 / 2.24 | 10.4 / 13.5 / 18.0 | 11.0 / 14.0 / 18.6 | 60 (91) | 15.4 (−7.2) | 14.9 / 73.3 |
| baked | 1000 | 1000 (1000) | 1 | 4096 | 0.06 / 0.09 / 0.12 | 0.23 / 0.35 / 1.27 | 30.5 / 40.4 / 56.1 | 30.8 / 40.7 / 56.4 | 30 (32) | 12.2 (−5.8) | 7.28 / 98.8 |
| baked (trimmed) | 1000 | 1000 (1000) | 1 | 1507 | 0.05 / 0.08 / 0.19 | 0.21 / 0.38 / 2.17 | 13.0 / 20.3 / 60.5 | 13.2 / 20.6 / 60.8 | 60 (76) | 14.0 (+2.3) | 10.2 / 82.3 |
| layered | 1000 | 8000 (5261) | 1 | 1751 | 0.11 / 0.20 / 0.83 | 0.65 / 1.03 / 2.94 | 19.1 / 42.8 / 231 | 20.0 / 43.6 / 231 | 30 (50) | 13.9 (−4.6) | 27.6 / 89.1 |
| baked | 2000 | 2000 (2000) | 1 | 4096 | 0.10 / 0.21 / 2.92 | 0.24 / 0.46 / 7.90 | 61.2 / 87.8 / 132 | 61.6 / 88.3 / 133 | 15 (16) | 13.7 (−7.4) | 10.9 / 145 |
| baked (trimmed) | 2000 | 2000 (2000) | 1 | 1508 | 0.10 / 0.15 / 0.20 | 0.32 / 0.45 / 0.66 | 25.1 / 34.2 / 52.2 | 25.5 / 34.7 / 52.7 | 30 (39) | 15.2 (−7.0) | 13.3 / 94.1 |
| layered | 2000 | 16000 (10505) | 1 | 1754 | 0.23 / 0.31 / 0.62 | 1.18 / 1.63 / 3.48 | 35.2 / 39.7 / 51.4 | 36.6 / 41.2 / 53.4 | 30 (27) | 16.8 (−6.5) | 58.2 / 109 |

Setup (1093 pieces, 8 layers max, atlas 656x590, sheet 1536x6528): read 47.8 ms, parse 1.79 ms, decode atlas 2.65 ms, decode sheet 53.9 ms, textures (`new ExtendedSheet`) 4.18 ms, GPU upload 84.9 ms, pre-resolve every action 9.94 ms.

Trimming, baked (trimmed): 104 cells of the spritesheet (every frame of the actions) cut to their opaque bounds in 6.08 ms (median of 6 scenarios, max 7.44 ms), reading their rows of the sheet once; counted in create.

Allocation and GCs from CDP (heap after a forced GC; KB allocated per 1000
frames with rendering and, in brackets, updates only):

| mode | chars | heap MB | alloc KB/1000 frames (update only) | GCs minor/major (ms) |
| --- | ---: | ---: | ---: | ---: |
| baked | 1 | 4.6 | 2540 (37) | 0/0 (0.00) |
| baked (trimmed) | 1 | 4.7 | 2537 (37) | 0/0 (0.00) |
| layered | 1 | 4.6 | 2598 (37) | 0/0 (0.00) |
| baked | 10 | 4.7 | 2538 (37) | 0/0 (0.00) |
| baked (trimmed) | 10 | 4.7 | 2541 (37) | 0/0 (0.00) |
| layered | 10 | 4.7 | 2644 (39) | 0/0 (0.00) |
| baked | 100 | 4.7 | 2540 (37) | 0/0 (0.00) |
| baked (trimmed) | 100 | 4.8 | 2538 (37) | 0/0 (0.00) |
| layered | 100 | 4.8 | 4862 (48) | 1/0 (1.70) |
| baked | 500 | 4.8 | 2537 (37) | 0/0 (0.00) |
| baked (trimmed) | 500 | 4.8 | 2539 (37) | 0/0 (0.00) |
| layered | 500 | 5.4 | 9385 (104) | 2/0 (1.67) |
| baked | 1000 | 4.8 | 2545 (37) | 0/0 (0.00) |
| baked (trimmed) | 1000 | 4.9 | 2537 (37) | 0/0 (0.00) |
| layered | 1000 | 6.1 | 15039 (174) | 4/0 (1.94) |
| baked | 2000 | 4.9 | 3004 (37) | 0/2 (7.88) |
| baked (trimmed) | 2000 | 5.0 | 2545 (37) | 0/0 (0.00) |
| layered | 2000 | 7.4 | 26941 (310) | 7/0 (2.95) |

Read **fill px/char** next to **particles**. The particle count drives the CPU:
`renderer.render()` writes and uploads every particle every frame (1.2 ms for
16000 layered particles, 0.3 ms for 2000 baked ones), and Pixi's render
allocates about 27 KB per frame at 2000 layered characters against about 3 KB
for either baked crowd. The fill drives the GPU, which rasterizes and blends
every pixel of every quad, transparent or not: 4096 per untrimmed baked
character, 1508 trimmed, 1754 layered (4 to 7 overlapping pieces). So on
SwiftShader the trimmed crowd is the fastest at every size (25 ms of GPU wait at
2000 characters, against 35 layered and 61 untrimmed). Layered only beat baked
because baked was untrimmed. Our update stays under a third of a millisecond at
2000 characters in every mode.

## Regenerating the definitions

`python3 tools/extended/build_fall.py` regenerates
[`fall.json`](../../sources/extended/definitions/fall.json): which frame each
step of each fall uses, its rotation, the pivot (the feet) and how far to lift
it so it rests on the ground.

`python3 tools/extended/build_death.py` regenerates
[`death.json`](../../sources/extended/definitions/death.json): where the
standing body is cut (`ELBOW`, `CHEST`, `CROTCH`, `KNEE`) into the `parts.blown`
fragments, and the shot deaths. `KNOCK_BACK` and `KNOCK_LIFT` are not drawn: they
are how far the game carries *Shot, thrown back* (*Shot, thrown back in a game*
gives the same numbers). Piece names start with `blown-` so they never clash with
the same frame's pieces in other definitions.

### Looks

`python3 tools/extended/build_look.py` regenerates
[`look.json`](../../sources/extended/definitions/look.json): 12 actions
(`walk_look_*`, `run_look_*`, `idle_look_*`, one per screen direction `t` the
head faces), each in the 4 directions `d` the character moves or faces, all
`bake: false`. Piece names have a `look-` part (`walk_left_3.look-head-to36`).

- **Frames and timing**: LPC's walk frames 1-8 and run frames 0-7 at 125 ms
  each; the idle holds frame 0 for `IDLE_HOLD` (500 ms) and breathes on frame 1
  (LPC's 1 px rise) for `IDLE_BREATH` (250 ms). Every frame of direction `d`
  takes its head from the same frame index of direction `t`.
- **Glued at the neck, frame by frame**: the head goes where the body's own
  head was. Both frames' head anchors (`head_anchor` in `build_fall.py`: centre
  x and chin y of the base head) are compared with their direction's standing
  frame (`walk_*_0`; a back-view head ends at the nape, 2 rows above a chin),
  so the turned head bobs with the body even though the side walks dip on
  frames 1 and 5 and the front and back walks on 3 and 7, and a side head
  taken from a running frame loses its 2 px forward lean on a front or back
  runner (a front head on a side runner takes the body's lean). From behind, a
  runner hunches its shoulders up to the nape, so a side head on a back runner
  goes `RUN_UP_LIFT` (2) px higher still, down to the same neck row. Half pixels
  round towards zero, so a side head on a front body sits where LPC draws it.
- **Long hair stays on the body**: the head group and the back hair of `t` are
  cut at the neck row of the composed frame (`erase` below it, `head-to<row>`,
  `headback-to<row>`); below that row the head group and back hair of the
  body's own frame are drawn (`hang-from<row>`, `hangback-from<row>`). A long
  curtain of hair keeps hanging down the back of someone walking away who turns
  the head, instead of turning like a cape; short hair and hats have nothing
  below the neck. Seen from the side, the strands hanging in front of the face
  (more than `FRONT_STRANDS`, 4.5 px, ahead of the body's own head centre) are
  dropped when the head turns (`hang-from<row>-back<column>`): with the face
  turned away they would float in the air. From behind with a side head, the
  hair hanging down the back moves `HANG_SHIFT` px (2, running 3) towards the
  back of the turned head: left of a head looking right, right of one looking
  left. The seam closer joins the 1-2 px gaps at the neck.
- **`t == d`** is the plain animation, as its layer groups (`look-headback`,
  `look-gearback`, `look-body`, `look-gear`, `look-head`): weapons and tools are
  left out like in every cut piece.
- **`t` behind the character** (`OVER_SHOULDER`): a head cannot turn 180°, so it
  looks back over the shoulder, the chin dropped 1 px onto it. Side walkers get
  the other side's head (walking left, looking right: the face turned back).
  Up and down walkers look over their **right** shoulder: walking towards the
  camera (`down`) the `left` head, walking away (`up`) the `right` head, both
  moved 1 px towards that shoulder. So `walk_look_up` facing `down` is the same
  profile as `walk_look_left` facing `down`, a pixel lower and further out.

`python3 tools/extended/build_gestures.py` regenerates
[`gestures.json`](../../sources/extended/definitions/gestures.json): which frame
each gesture takes its pieces from and how they move, where the side kneel cuts
the standing legs
(`KNEE_SEP`, `KNEE_ROW`, `SHIN_END`, `FOOT_ROW`), the hit tilts (`HIT_TILT`)
and the timing. Cut pieces are named `<frame>.gesture-<part>`; whole frames
reuse the recipe (the pivot) the falls, the deaths or the handguns gave them,
so one name keeps one recipe.

### Social

`python3 tools/extended/build_social.py` regenerates
[`social.json`](../../sources/extended/definitions/social.json); it draws
nothing, so it has no props and no image. Cut pieces are named
`<frame>.social-<part>` (`spellcast_down_3.social-outleft`), so they never
clash with another definition's pieces of the same frame.

- `sleeves()` is the union of the sleeved torso items (`SLEEVE_ITEMS`) in a
  frame and `overhang()` the pixels they add around an arm (at most 2 px out,
  off the base body): `armless` (the torso without its arms) drops them, as
  one-row rects in `whole`.
- `TALK` lists the talking frames (an arm code for each arm, the head nod, the
  duration), `TALK_SRC` the frame of each arm code and `TALK_PAD` how far around
  its mask an arm is taken; `NO_SEAMS` lists the actions with `seams: false`.

### Melee

[`melee.json`](../../sources/extended/definitions/melee.json) and
`spritesheets/extended/melee.png` are written by [`build_melee.py`](build_melee.py):

```bash
python3 tools/extended/build_melee.py            # --debug prints the measurements
```

The baton is drawn as pixel rows (`BATON`, 13 px pointing forward, the grip at the
left end; `BATON_SHORT`, foreshortened; `PAL`), outlined like the weapons. A
`Pose` is a frame in pieces that move apart (legs in two, upper body without some
arms, head, back hair, gear); `Guard` is the guard's pose per direction. Where
things go is measured on the base sprites, per body type and direction: the guard's
lead fist and the jab arm's shoulder end (kept hidden behind the torso,
`torso_front`; `JAB_REACH`, `JAB_LEAN`, `JAB_HALF`), where the fist goes facing the
camera and away from it (`FIST_DOWN`, `FIST_UP`, `RAISED_HANDS`), the backs of the
waists the cross matches (`back_edge_at`; `CROSS_MARGIN`, `CROSS_LEAD_BACK`), the
legs' crotch and the hips' front where the kicking leg goes (`KICK_ROOT`,
`FRONT_LEG_RECT`, `FRONT_THIGH_END`, `KICK_LEAN`; `SOLE_RECT`, `KICK_UP` facing the
camera or away), the shove's step and palms (`SHOVE_STEP`, `SHOVE_GAP`,
`PALM_RECTS`, `UP_HANDS`), and the baton's fist in every frame (`fist_near`: the
arm-mask pixel nearest a hint, with an offset where the raised fist is above the
mask's rows). `BATON_SIDE` and `BATON_UP` list the frames of the strike (frame, the
fist hint, the baton's angle, behind the body or not, duration, hit);
`BATON_RAISED` and `BATON_RAISED_RECT` place it facing the
camera. The other timings are `BOUNCE`, `JAB_T`, `CROSS_T`, `KICK_T` and `SHOVE_T`.
Cut pieces are named `<frame>.melee-<part>` and only the ones some frame draws are
kept; whole frames reuse the recipe another definition gave them, or have none of
their own (no pivot), so one name keeps one recipe across the packs.

### Carrying and panic

[`carry_panic.json`](../../sources/extended/definitions/carry_panic.json) and
`spritesheets/extended/carry_panic.png` are written by
[`build_carry_panic.py`](build_carry_panic.py):

```bash
python3 tools/extended/build_carry_panic.py
```

The bag is drawn there as outlined pixel rows (`SIDE`: the broad side, 9 px of
kraft paper inside the outline, the two handles meeting in the fist; `FRONT`: the
narrow side with the crease; a leek and a baguette lean out of the top), its pivot
the top of the handles; `bag_view` also draws each view swung a pixel either way
from the rim (`RIM`) down. `grip_of` finds the right fist of a frame on the arm mask
(`hand_info` in `build_guns.py`) and puts that pivot on the middle of the fist's
bottom row, so the handles go up into the fist and the fist (`<frame>.bag-fist`, arm
pixels around it) is drawn again over them. `SWAY` / `SWAY_FRONT` say which frames
use a swung view, `CARRY` which arm holds the bag from the front and the back, `OUT`
and `FAR_FORWARD` how far it moves off the fist there and facing left, `HIP_ROWS` the
standing hips under the walk's legs, `IDLE` the standing frames. The panic run's
near arm follows `FLAIL` (degrees turned forward, from the side), its rise `BOUNCE`, its
hair `TAIL_LIFT`. The cower's way down is `INTRO_T`, its arms turn `COWER_ARM`
degrees (`SIDE_ARM` from the side, `CROUCH_LEAN` and `SIDE_HEAD` the head's step forward, `TURNED_ROOT` where a
turned arm's root ends), the head sinks `COWER_DUCK` (`LANDING_DUCK` on the knees),
long hair is moved by `HANG_LIFT`, `HAIR_LIFT` and `STRANDS`; `TREMBLE` is the held
loop and `loopFrom` its first frame (the `hold` event, as in the gestures). The
wounded walk's timing is `WOUND_T`, its legs `WOUND_LEGS`, its dip `WOUND_DIP`, its
lurch `WOUND_LURCH`, its lean `WOUND_LEAN`. The kneeling legs are the gestures'
(`side_kneel`, `hurt_2`, `sit_up_0`), cut again under this definition's names. Piece
names have a `bag-`, `panic-` or `wound-` part (`walk_right_0.bag-fist`,
`spellcast_down_5.panic-leftarmtop`); whole frames reuse the recipe another definition
gave them.

### Blast

[`blast.json`](../../sources/extended/definitions/blast.json) is written by
[`build_blast.py`](build_blast.py):

```bash
python3 tools/extended/build_blast.py
```

`LIFT` is how high the body flies over where it lies; `LAUNCH_SIDE` (duration, height,
turn, jump frame) and `LAUNCH_FRONT` (duration, height) are the launch's steps. From the
side the jolt and the whip are `spellcast_*_4` and `_5` with the head and back hair of
`idle_*_0` (`standing`), turning around the feet; then LPC's own jump frames
(`side_actions`, `jumped`: the jump's body and gear with `idle_*_0`'s head and back hair
glued at the jump's head, all turning around the jump's feet and kept on the ground as
the falls do, `ground_offset`, before they are lifted), moved so that lying flat they
would have their head on *fall forward*'s last frame's. `JUMP_FLY` (jump frame, turn,
height) is the flight from the side, `JUMP_DROP` and `JUMP_HIT` the landing's first two
frames before *fall forward*'s last three (its twist lifted for the bounce). Facing
away from the camera the third step hangs the legs of `HANG_LEGS` (`jump_up_4`, cut at
the waist) from the hips of the flying body (`HIP_ROW`), unturned; facing the camera
that step's legs turn `TUCK` degrees out instead. Facing the camera or away from it the
flight is `FLY_N` frames of `FLY_MS`, one turn of a cycle (`fly_pose`): the arms turn
`ARM_BASE` ± `ARM_AMP` sin p, the legs ± `LEG_AMP` cos p, the body `BOB` px up and down
and `WOBBLE` degrees; the launch's last step is the cycle's frame before the first.
`LAND_FRONT` (duration, height, wobble, arms, legs, hair, event) is the landing facing
the camera before *fall forward*'s last frame; away from the camera `UP_DROP` (duration,
height, turn) turns the body over around its feet (`FEET`) before the left fall's last
three frames. `SHADOW_FRONT` moves the shadow facing the camera or away from it,
`centroid` measures where it rests. The flying body facing the camera or away from it is
a `Flyer`: `FRONT_SRC` (`hurt_5`), its legs above `FRONT_LEG_ROW` (the feet beside the
hips on the next rows too) and its arms from `FRONT_ARM_ROW` beside the head
(`FRONT_ARM_X`). Every piece turns around the middle of the body (`FRONT_Q`), each limb
around its joint (an arm's shoulder, a leg's inner corner at the hip); a limb reaches
`OVERLAP` px under the core at its joint. An arm is two pieces (`split_limb`): its root
under the core and the rest, from `LIMB_OVER` px past the shoulder, over the head. The
head is split too (`hair_split`): long hair beyond the top of the head (but `HAIR_KEEP`
rows) is a piece of its own, moved `HAIR_UP` px towards the head in the air. Cut pieces
are named `<frame>.blast-<part>` (`jump_right_3.blast-body`,
`idle_right_0.blast-j3head` for the head glued on that jump frame, `hurt_5.blast-armlx`
for the rest of that arm); whole frames reuse the recipe another definition gave them
(`SHARED`).

### Weapons

The definitions (`shotgun.json`, `m16.json`, `ak47.json`, `pistol.json`,
`revolver.json` in
[`sources/extended/definitions/`](../../sources/extended/definitions/)) and the
props PNGs are generated by [`build_guns.py`](build_guns.py), which holds the
weapon art (`WEAPONS`: side, front and back views as pixel rows), the poses
(which source frame each part comes from, where the hands and the gun go) and
writes every frame explicitly:

```bash
python3 tools/extended/build_guns.py
```

Requires Python 3 with Pillow and numpy. Edit the pose tables (`WALK`, `RUN`,
`SHOOT`, `LOW_DOWN`, `PORT_UP`) or the `SHOTGUN_SCRIPT` / `RIFLE_SCRIPT`
timing, regenerate, and check the result in the app's preview. The handguns
(`hand=True` in `WEAPONS`) have no pose tables: `Author.carry` follows the fist
of every walk/run frame (`CARRY_ANGLES`, `CARRY_FORWARD`, `HANG_INWARD`,
`CARRY_BARREL`) and
`Author.shoot_hand` uses `HAND_SHOOT_FRAME` with the `PISTOL_SCRIPT` /
`REVOLVER_SCRIPT` timing. Only the views of
a weapon that some frame draws go into its PNG.

Aiming (`Author.held`, `Author.aim`, `Author.aim_walk`) uses the shot's pose cut
into legs, torso and arms (`Author.split_pose`, `AIM_CUT`): `.aim-legs`, `.aim-torso`
and `.aim-arms`, the arms taken with a pixel around them and, above the rows of the arm
mask, from the bare arms (`bare_arms`, `raised_arms`), so unmoved they rebuild the
shot's first frame exactly. The roles in `held` say what the breath leaves (`STILL`:
the legs). `.aim-hips` is the hip band under the
side walk legs (`HIPS_FRAME`, `HIPS_BAND`, `HIPS_MIN`); `.aim-torso-walk` the walking
torso (`WALK_WAIST`). From the side the shots and aims of every gun take the walk's head
and back hair glued at the neck (`Author.walk_head`: `walk_*_0.aim-head`, the hair as
it hangs walking, a ponytail included). `AIM_SCRIPT` is the breathing,
`AIM_WALK_MS` the walk timing. From the side the long guns' pose is `Author.side_pose`
(`SHOOT["right"]`: the frame, the head's frame, where the fists are, how far the near
arm moves, where its hand is drawn again over the gun, and the frame and rows of the
back under the torso), cut the same way for the shot and the aim (`split_side`:
`.aim-far` and `.aim-near`, `.aim-nearhand`, `.aim-back`, the walk's `.aim-head` and
`.aim-headback`).
Borrowed arms (`Author.borrowed_arm`): the handguns' gun arm away from the viewer
(`up_gun_arm`, `UP_ARM_INSET`, `UP_GUN`), the rifles' left elbow (`up_elbow`,
`UP_ELBOW_OUT`) and the whip's arm across the chest; `Author.hair_fill`
(`HAIRFILL_FROM`) is the long hair under the up poses. The strikes are `Author.butt`
(`BUTT`: the frame of each step and where its fists or the gun are, `BUTT_SCRIPT`;
where the leading hand holds the reversed stock and the butt plate, `BUTT_HOLD`,
`BUTT_END`) and `Author.whip` (`WHIP`: the frame, the fist and the view of the gun of
each step, `WHIP_SCRIPT`); `Author.smear` draws the light smear of a swing into the
props (`SMEAR_RGBA`, `SMEAR_GAP`, `SMEAR_BOW`, `BUTT_SMEAR`). The fists are given for
the male body and found again on each body's bare arms (`find_fist`, which also sees a
fist raised above the rows the arm mask covers); the hands drawn again over the gun are
`.gunfist`, `.neararm`, `.gunhands` and `.gunhand` pieces. More views are turned the
first time a frame needs one (`Author.view`: `<w>_u45`, `_u90`, `_d80` for the
handguns, `<w>_wu45`, `_wu90`, `_wd45`... from the revolver's `whipside`, `<w>_r5`
and the upright `<w>_front` for the long guns), as are the smears, the stock
end-on (`<w>_buttend`) and the rimmed hanging view (`<w>_edgerim`); they go into the
PNG after the old views, which keep their place (`<w>_aim`, the rifles' view aimed at
the viewer, is now rimmed: `rimmed`, `RIM`). Whole frames take the recipe another
definition gave the same name (`OTHER_FRAMES`: `thrust_up_5` has the falls' pivot).
`STRAFE_ACTIONS` writes `<w>_aim_strafe_right` / `_left` (the walk legs of the
perpendicular direction under the aimed upper body); it is off: the twist reads at full
size, but zoomed in the waist does not match (a torso facing the viewer is 4-5 px wider
than hips seen from the side, and the other way round) and those walk legs keep bits of
their swinging arms at the hips.

A piece name used by several
definitions (the weapons share their poses) must have the same recipe in all of
them: the build cuts it once. New actions can also be written by hand: any JSON with the same
shape added to `EXTENDED_DEFINITIONS` in
[`sources/extended/build.ts`](../../sources/extended/build.ts) shows up in the app.

### Phone

[`phone.json`](../../sources/extended/definitions/phone.json) and
`spritesheets/extended/phone.png` are written by
[`build_phone.py`](build_phone.py), which holds the phone art (`BACK`: the case
and the lens; `SCREEN`: the lit screen, two pages; `SIDE`: edge-on, already
tilted, two brightnesses, with a translucent `GLOW` row above the screen), all
outlined like the weapons:

```bash
python3 tools/extended/build_phone.py
```

The pose is `POSE` (`spellcast` frame 2) in every direction: its upper body,
backpack and hands with the phone, over its own legs when standing and over
LPC's walk 1-8 when walking (the upper body follows the walk's head bob, as in
the rifle walks). Where the phone goes is measured on the base sprites
(`Author.hold`): facing the camera, centred on the gap between the fists,
`DOWN_GAP` rows under the bottom of the neck, the fists drawn again over its
last `FINGERS_OVER` rows; from the side, `SIDE_AT` from the front and top of
the hands, the near hand drawn again over it; from behind, `Author.peek`
searches the place next to the neck where about `UP_SHOW` screen pixels show
over the bare head and shoulder and nothing sticks out under the shoulder. The
head looks down as listed above (`TIP`, `NOD`, the eyes found from the neutral
expression patch as in the falls); from the side only the head above the chin
tips (`head-tip`), the long hair below it hangs straight (`head-hang`), or it
would swing out behind the back. `IDLE` lists the standing frames (duration,
breath, screen page, nod). Piece names are `<frame>.phone-<kind>` (`hands`,
`legs` and the usual kinds), so they never clash with the weapons' or the
falls' pieces of the same frame.

### Police cap

The *Police Cap* hat (`hat_cap_police`, `black`, worn by all the
[police presets](../../README.md#preset-policía-de-la-ciudad-de-buenos-aires))
is an ordinary LPC item, not an extended action: its spritesheets in
`spritesheets/hat/cloth/police_cap/adult/` and its sheet definition are written
by [`build_police_cap.py`](build_police_cap.py). The script holds the cap art
(one PixelLab drawing per direction, as pixel rows of the five cloth-ramp
shades plus the lettering; the back view is closed and the lettering replaces
PixelLab's badge, both by hand) and places it on every frame of every animation by
matching each frame of the base heads against walk frame 0; `TILTED` lists the
frames where the head pitches forward (hurt, landing a jump). The extended
actions pick the cap up with the rest of the head.

```bash
python3 tools/extended/build_police_cap.py
```

## Known limits

- Only `male` and `female` are authored.
- Items without `run` sprites (several jackets and backpacks) are missing from
  LPC's own `run` row; the shotgun run takes the upper body from a `run` frame, so
  such jackets are missing there too. Backpacks/capes are taken from a walking frame.
- Shooting away from the viewer, a handgun is mostly hidden by the head: only
  its back peeks out at the right side, and a wide hat or long hair can hide it
  all (as with LPC's own bow). The phone seen from behind is the same: a glint
  over the right shoulder, hidden by long hair.
- The looks cut long hair at the neck: a back-view head on a side walker
  (`walk_look_up` facing left or right) or a front-view head on one ends in a
  straight line at the shoulders, with the body's own long hair behind it.
- The blast's body facing the camera or away from it is LPC's `hurt_5`, foreshortened
  (about 35 px long): its flailing reads smaller than from the side, and a black cap over
  a black uniform (the police presets) reads as one dark shape there. From the side the
  lying body is *fall forward*'s, 8 px further back flying left than a mirror of flying
  right, so the left launch carries the body less far forward.
- Pixel art rotated at arbitrary angles gets jagged; large angles use
  pre-rotated sprites (`shotgun_r20`, `shotgun_rn30`...) and runtime rotation is
  kept to small kicks and the spinning shell.

## Credits

The weapon art (`spritesheets/extended/shotgun.png`, `m16.png`, `ak47.png`,
`pistol.png`, `revolver.png`), the phone (`phone.png`), the baton (`melee.png`)
and the shopping bag (`carry_panic.png`) are credited in each definition's
`props.credits` (CC-BY-SA 3.0 / GPL 3.0, brotochola). The app adds it
to the credits list and downloads whenever the extended actions are rendered.
Everything else in the extended region is cut from the selected LPC items, whose
credits already apply.

The `cleanedge` rotation (`sources/extended/clean-edge.ts`) ports
[cleanEdge](https://torcado.com/cleanEdge/) by torcado (MIT) to rotate pieces.
