#include "biomes.h"
#include "util.h"
#include "finders.h"
#include <stdio.h>
#include <string.h>
int main(int argc,char**argv){
  unsigned char c[256][3]; initBiomeColors(c);
  if(argv[1][0]=='b'){ // blood colors
    printf("    ");
    for(int i=0;i<256;i++){ printf("0x%02x%02x%02x,%s",c[i][0],c[i][1],c[i][2], (i%8==7)?"\n    ":" "); }
    return 0;}
  if(argv[1][0]=='j'){
    printf("export const BIOMES = {\n");
    for(int i=0;i<256;i++){ const char*n=biome2str(MC_NEWEST,i); if(!n) continue;
      int dim=getDimension(i);
      printf("  %d: { id: '%s', color: '#%02x%02x%02x', dim: %d },\n",i,n,c[i][0],c[i][1],c[i][2],dim);}
    printf("};\n\nexport const VERSIONS = [\n");
    for(int v=MC_B1_7; v<=MC_NEWEST; v++){ printf("  { mc: %d, name: '%s' },\n", v, mc2str(v)); }
    printf("];\n\nexport const NEWEST = %d;\n\nexport const STRUCTURES = {\n", MC_NEWEST);
    for(int s=1;s<FEATURE_NUM;s++) printf("  %d: '%s',\n", s, struct2str(s));
    printf("};\n");
    printf("\n// Biome names used before 1.18, where they differ.\nexport const LEGACY_NAMES = {\n");
    for(int i=0;i<256;i++){ const char*a=biome2str(MC_1_17,i), *b=biome2str(MC_NEWEST,i); if(a&&b&&strcmp(a,b)) printf("  %d: '%s',\n",i,a); else if(a&&!b) printf("  %d: '%s',\n",i,a);}
    printf("};\n\n// Biomes that can generate, per version (bitset of ids, as hex strings of 256 bits).\nexport const AVAILABLE = {\n");
    for(int v=MC_B1_7; v<=MC_NEWEST; v++){ unsigned char bits[32]={0};
      for(int i=0;i<256;i++){ if(isOverworld(v,i) || (v>=MC_1_16_1 && getDimension(i)==DIM_NETHER && i!=8) || (v<MC_1_16_1 && i==8) || (v>=MC_1_9 && getDimension(i)==DIM_END && i!=9) || (v<MC_1_9 && i==9)) bits[i>>3]|=1<<(i&7);}
      printf("  %d: '",v); for(int k=0;k<32;k++) printf("%02x",bits[k]); printf("',\n");}
    printf("};\n");
    return 0;}
}
