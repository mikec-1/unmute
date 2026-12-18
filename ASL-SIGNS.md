# ASL signs the model knows

All 250 signs in the GestureSign model, best first. Accuracy is how often the
model's first guess was right for that sign on three signers it never trained
on, choosing among all 250 signs. Source: `labels.json` at GestureSign revision
1491e0f974. Results on our webcam will differ, and a shorter list scores higher.

37 signs score 90% or more, 100 score 80% or more, and 60 score under 60%.

To use a sign, add its **name** to `VOCAB` in `src/components/AslComposer.tsx`
and run `node scripts/setup-asl.mjs`.

Pairs the model mixes up most (avoid having both in the list): awake/wake,
lamp/snack, finger/wait, quiet/shhh, sleep/nap, pencil/pen, cry/cheek,
mouth/lips, brother/boy.

| Name | Shown as | Accuracy |
|---|---|---:|
| nose | nose | 100% |
| sad | sad | 100% |
| brown | brown | 98% |
| napkin | napkin | 98% |
| clown | clown | 98% |
| black | black | 97% |
| cute | cute | 97% |
| nuts | nuts | 97% |
| owl | owl | 97% |
| high | high | 97% |
| airplane | airplane | 97% |
| gum | gum | 97% |
| uncle | uncle | 97% |
| frenchfries | french fries | 96% |
| flower | flower | 95% |
| happy | happy | 95% |
| shhh | shh | 95% |
| cowboy | cowboy | 95% |
| water | water | 95% |
| tiger | tiger | 95% |
| because | because | 94% |
| horse | horse | 93% |
| icecream | ice cream | 93% |
| radio | radio | 93% |
| frog | frog | 93% |
| bug | bug | 93% |
| thirsty | thirsty | 93% |
| chin | chin | 93% |
| stuck | stuck | 93% |
| where | where | 93% |
| giraffe | giraffe | 92% |
| donkey | donkey | 92% |
| bird | bird | 92% |
| for | for | 92% |
| home | home | 91% |
| hungry | hungry | 90% |
| eye | eye | 90% |
| taste | taste | 90% |
| white | white | 90% |
| food | food | 90% |
| please | please | 90% |
| mouse | mouse | 89% |
| cow | cow | 89% |
| first | first | 89% |
| duck | duck | 88% |
| aunt | aunt | 88% |
| another | another | 88% |
| arm | arm | 88% |
| mom | mom | 88% |
| better | better | 88% |
| blue | blue | 88% |
| doll | doll | 88% |
| pig | pig | 88% |
| weus | we / us | 87% |
| police | police | 87% |
| finish | finish | 87% |
| callonphone | call (on phone) | 87% |
| green | green | 87% |
| orange | orange | 87% |
| red | red | 87% |
| toothbrush | toothbrush | 87% |
| wolf | wolf | 87% |
| outside | outside | 86% |
| who | who | 86% |
| yourself | yourself | 86% |
| bye | bye | 86% |
| if | if | 86% |
| potty | potty | 86% |
| lips | lips | 85% |
| refrigerator | refrigerator | 85% |
| blow | blow | 85% |
| drink | drink | 85% |
| boy | boy | 85% |
| grandpa | grandpa | 85% |
| empty | empty | 84% |
| ear | ear | 84% |
| thankyou | thank you | 84% |
| yesterday | yesterday | 84% |
| shirt | shirt | 84% |
| bad | bad | 84% |
| why | why | 84% |
| chocolate | chocolate | 83% |
| lion | lion | 83% |
| pizza | pizza | 83% |
| pretty | pretty | 83% |
| TV | TV | 83% |
| sleepy | sleepy | 83% |
| talk | talk | 83% |
| shoe | shoe | 83% |
| loud | loud | 82% |
| yucky | yucky | 82% |
| hair | hair | 81% |
| no | no | 81% |
| toy | toy | 81% |
| same | same | 81% |
| like | like | 81% |
| animal | animal | 80% |
| not | not | 80% |
| see | see | 80% |
| time | time | 80% |
| head | head | 80% |
| hot | hot | 80% |
| later | later | 80% |
| hello | hello | 79% |
| tooth | tooth | 79% |
| shower | shower | 78% |
| have | have | 78% |
| dry | dry | 78% |
| many | many | 78% |
| hat | hat | 78% |
| face | face | 78% |
| bath | bath | 77% |
| book | book | 77% |
| dryer | dryer | 77% |
| farm | farm | 77% |
| penny | penny | 77% |
| noisy | noisy | 76% |
| pool | pool | 76% |
| sun | sun | 76% |
| grandma | grandma | 76% |
| man | man | 76% |
| yellow | yellow | 75% |
| balloon | balloon | 75% |
| kiss | kiss | 75% |
| flag | flag | 75% |
| story | story | 75% |
| zebra | zebra | 75% |
| dad | dad | 74% |
| hesheit | he / she / it | 73% |
| think | think | 73% |
| find | find | 73% |
| girl | girl | 73% |
| down | down | 73% |
| fish | fish | 73% |
| mad | mad | 73% |
| table | table | 72% |
| sick | sick | 72% |
| wake | wake | 72% |
| fine | fine | 72% |
| child | child | 72% |
| closet | closet | 72% |
| make | make | 72% |
| dance | dance | 71% |
| apple | apple | 71% |
| bee | bee | 71% |
| store | store | 71% |
| cheek | cheek | 71% |
| will | will | 71% |
| tomorrow | tomorrow | 71% |
| snow | snow | 70% |
| read | read | 70% |
| fall | fall | 70% |
| hen | hen | 70% |
| jacket | jacket | 70% |
| gift | gift | 70% |
| clean | clean | 69% |
| haveto | have to | 69% |
| any | any | 69% |
| minemy | mine / my | 69% |
| pretend | pretend | 69% |
| sticky | sticky | 69% |
| feet | feet | 68% |
| smile | smile | 68% |
| old | old | 67% |
| rain | rain | 67% |
| up | up | 67% |
| puzzle | puzzle | 66% |
| dirty | dirty | 65% |
| can | can | 65% |
| kitty | kitty | 65% |
| scissors | scissors | 65% |
| drawer | drawer | 65% |
| now | now | 65% |
| wet | wet | 65% |
| carrot | carrot | 65% |
| jump | jump | 64% |
| glasswindow | glass / window | 63% |
| elephant | elephant | 63% |
| backyard | backyard | 63% |
| into | into | 62% |
| open | open | 62% |
| owie | owie | 62% |
| yes | yes | 62% |
| wait | wait | 61% |
| pajamas | pajamas | 61% |
| room | room | 61% |
| cut | cut | 61% |
| that | that | 61% |
| morning | morning | 60% |
| moon | moon | 60% |
| cereal | cereal | 60% |
| bed | bed | 60% |
| milk | milk | 59% |
| underwear | underwear | 59% |
| brother | brother | 59% |
| goose | goose | 58% |
| bedroom | bedroom | 58% |
| look | look | 58% |
| alligator | alligator | 57% |
| fireman | fireman | 57% |
| say | say | 57% |
| garbage | garbage | 57% |
| hide | hide | 56% |
| mitten | mitten | 56% |
| before | before | 55% |
| mouth | mouth | 55% |
| ride | ride | 55% |
| beside | beside | 55% |
| cat | cat | 54% |
| puppy | puppy | 54% |
| drop | drop | 53% |
| grass | grass | 53% |
| car | car | 53% |
| tongue | tongue | 52% |
| on | on | 52% |
| pen | pen | 52% |
| after | after | 50% |
| dog | dog | 50% |
| tree | tree | 49% |
| stay | stay | 49% |
| zipper | zipper | 49% |
| every | every | 48% |
| all | all | 47% |
| touch | touch | 47% |
| listen | listen | 46% |
| person | person | 46% |
| nap | nap | 44% |
| hate | hate | 44% |
| quiet | quiet | 44% |
| jeans | jeans | 43% |
| close | close | 42% |
| give | give | 42% |
| fast | fast | 41% |
| finger | finger | 39% |
| boat | boat | 38% |
| pencil | pencil | 37% |
| cry | cry | 37% |
| vacuum | vacuum | 37% |
| lamp | lamp | 36% |
| stairs | stairs | 35% |
| chair | chair | 34% |
| go | go | 34% |
| sleep | sleep | 29% |
| snack | snack | 26% |
| hear | hear | 25% |
| helicopter | helicopter | 24% |
| night | night | 20% |
| cloud | cloud | 18% |
| there | there | 16% |
| awake | awake | 11% |
