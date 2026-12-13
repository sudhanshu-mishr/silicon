// Evaluate every operator on identical unsigned operands, truncated to 16 bits.
module tb;
  reg [15:0] a,b;
  integer fd;
  initial begin
    fd=$fopen("inputs.txt","r");
    while ($fscanf(fd,"%d %d",a,b)==2)
      $display("%0d %0d %0d %0d %0d",a+b,a-b,a^b,a|b,a&b);
    $finish;
  end
endmodule
